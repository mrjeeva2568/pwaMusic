export interface InitialSeekTarget {
  songId: string
  position: number
}

export interface StreamSyncInput {
  songId: string | null
  streamUrl: string
  playToken: number
  initialSeek: InitialSeekTarget | null
  audioCurrentTime: number
}

export interface StreamSyncResult {
  action: 'full_reset' | 'preserve_pending' | 'load'
  seekTo: number | null
  shouldPlay: boolean
  consumeInitialSeek: boolean
  isNewSong: boolean
}

export interface RecoverySchedule {
  scheduled: boolean
  exhausted: boolean
  attempt: number
  delayMs: number
}

export const MAX_RECOVERY_ATTEMPTS = 4
export const MAX_UNEXPECTED_PAUSE_RETRIES = 2
export const BASE_RECOVERY_DELAY_MS = 1_500
export const MAX_RECOVERY_DELAY_MS = 12_000

/**
 * Coordinates playback intent, position preservation, one-time session seek,
 * and automatic stream recovery across temporary empty streamUrl states,
 * audio errors, resolve errors, stalls, and unexpected pauses.
 */
export class StreamRecoveryController {
  userWantsPlayback = false
  lastSongId: string | null = null
  pendingSeek: number | null = null
  recoveryAttempts = 0
  unexpectedPauseAttempts = 0
  awaitingRecovery = false
  exhausted = false
  notAllowed = false
  pendingVisibleResume = false
  visibleResumeUsed = false
  private consumedInitialKey: string | null = null

  syncStream(input: StreamSyncInput): StreamSyncResult {
    const { songId, streamUrl, playToken, initialSeek, audioCurrentTime } = input

    if (!songId) {
      this.fullReset()
      return {
        action: 'full_reset',
        seekTo: null,
        shouldPlay: false,
        consumeInitialSeek: false,
        isNewSong: false,
      }
    }

    if (!streamUrl) {
      // Temporary empty streamUrl while resolving/recovering the same song.
      // Preserve position, retry count, and playback intent so recovery resumes seamlessly.
      const isSameActiveSong = this.lastSongId === songId
      if (isSameActiveSong) {
        if (audioCurrentTime > 0 && Number.isFinite(audioCurrentTime)) {
          this.pendingSeek = audioCurrentTime
        }
        if (playToken > 0 && !this.notAllowed) {
          this.userWantsPlayback = true
        }
      } else {
        // Switching to a new song whose URL is still loading.
        this.lastSongId = songId
        this.recoveryAttempts = 0
        this.unexpectedPauseAttempts = 0
        this.awaitingRecovery = false
        this.exhausted = false
        this.notAllowed = false
        this.pendingSeek = null
        this.userWantsPlayback = playToken > 0
        this.pendingVisibleResume = false
        this.visibleResumeUsed = false
      }
      return {
        action: 'preserve_pending',
        seekTo: this.pendingSeek,
        shouldPlay: false,
        consumeInitialSeek: false,
        isNewSong: !isSameActiveSong,
      }
    }

    const isSameSong = this.lastSongId === songId
    let consumeInitialSeek = false

    if (!isSameSong) {
      this.lastSongId = songId
      this.recoveryAttempts = 0
      this.unexpectedPauseAttempts = 0
      this.awaitingRecovery = false
      this.exhausted = false
      this.notAllowed = false
      this.pendingVisibleResume = false
      this.visibleResumeUsed = false
      this.pendingSeek = null

      if (initialSeek && initialSeek.songId === songId && initialSeek.position > 0) {
        const key = `${initialSeek.songId}:${initialSeek.position}`
        if (this.consumedInitialKey !== key) {
          this.pendingSeek = initialSeek.position
          this.consumedInitialKey = key
          consumeInitialSeek = true
        }
      }
    } else {
      // Same song received a fresh streamUrl (recovery, retry, or quality change).
      if (audioCurrentTime > 0 && Number.isFinite(audioCurrentTime)) {
        this.pendingSeek = audioCurrentTime
      }
      if (initialSeek && initialSeek.songId === songId && initialSeek.position > 0) {
        const key = `${initialSeek.songId}:${initialSeek.position}`
        if (this.consumedInitialKey !== key && this.pendingSeek === null) {
          this.pendingSeek = initialSeek.position
          this.consumedInitialKey = key
          consumeInitialSeek = true
        } else if (this.consumedInitialKey !== key) {
          this.consumedInitialKey = key
          consumeInitialSeek = true
        }
      }
    }

    if (playToken > 0 && !this.notAllowed && !isSameSong) {
      this.userWantsPlayback = true
    } else if (playToken > 0 && !this.notAllowed && isSameSong && !this.awaitingRecovery) {
      this.userWantsPlayback = true
    }

    const shouldPlay = this.userWantsPlayback && !this.notAllowed
    return {
      action: 'load',
      seekTo: this.pendingSeek,
      shouldPlay,
      consumeInitialSeek,
      isNewSong: !isSameSong,
    }
  }

  onUserPlay() {
    this.notAllowed = false
    this.userWantsPlayback = true
    this.pendingVisibleResume = false
  }

  onUserPause() {
    this.userWantsPlayback = false
    this.awaitingRecovery = false
    this.pendingVisibleResume = false
  }

  onManualRetry() {
    this.recoveryAttempts = 0
    this.unexpectedPauseAttempts = 0
    this.exhausted = false
    this.notAllowed = false
    this.awaitingRecovery = true
    this.pendingVisibleResume = false
    this.userWantsPlayback = true
  }

  onNaturalEnded() {
    this.userWantsPlayback = false
    this.awaitingRecovery = false
    this.pendingVisibleResume = false
    this.pendingSeek = null
  }

  onPlaySuccess() {
    this.recoveryAttempts = 0
    this.unexpectedPauseAttempts = 0
    this.awaitingRecovery = false
    this.exhausted = false
    this.notAllowed = false
    this.pendingVisibleResume = false
    this.visibleResumeUsed = false
  }

  onPlayRejected(isNotAllowedError: boolean, stayPausedOnAnyReject = false) {
    if (isNotAllowedError || stayPausedOnAnyReject) {
      this.userWantsPlayback = false
      this.awaitingRecovery = false
      this.pendingVisibleResume = false
      if (isNotAllowedError) this.notAllowed = true
    }
  }

  onPositionCaptured(position: number) {
    if (position > 0 && Number.isFinite(position)) {
      this.pendingSeek = position
    }
  }

  clearPendingSeek() {
    this.pendingSeek = null
  }

  scheduleRecovery(currentTime?: number): RecoverySchedule {
    if (!this.userWantsPlayback || !this.lastSongId || this.notAllowed) {
      return { scheduled: false, exhausted: false, attempt: this.recoveryAttempts, delayMs: 0 }
    }
    if (currentTime !== undefined && currentTime > 0 && Number.isFinite(currentTime)) {
      this.pendingSeek = currentTime
    }
    if (this.recoveryAttempts >= MAX_RECOVERY_ATTEMPTS) {
      this.awaitingRecovery = false
      this.exhausted = true
      return { scheduled: false, exhausted: true, attempt: this.recoveryAttempts, delayMs: 0 }
    }
    const attemptIndex = this.recoveryAttempts
    this.recoveryAttempts += 1
    this.awaitingRecovery = true
    this.exhausted = false
    const delayMs = Math.min(MAX_RECOVERY_DELAY_MS, BASE_RECOVERY_DELAY_MS * Math.pow(2, attemptIndex))
    return { scheduled: true, exhausted: false, attempt: this.recoveryAttempts, delayMs }
  }

  shouldResumeOnOnline(): boolean {
    return this.userWantsPlayback && Boolean(this.lastSongId) && !this.notAllowed && this.awaitingRecovery && !this.exhausted
  }

  onOnline(): boolean {
    if (!this.userWantsPlayback || !this.lastSongId || this.notAllowed) return false
    if (this.exhausted) {
      this.recoveryAttempts = 0
      this.exhausted = false
      this.awaitingRecovery = true
      return true
    }
    return this.awaitingRecovery
  }

  onBufferedUnexpectedPause(isHidden: boolean): boolean {
    if (!this.userWantsPlayback || this.notAllowed || this.visibleResumeUsed || !isHidden) {
      return false
    }
    this.pendingVisibleResume = true
    return true
  }

  consumeVisibleResume(): boolean {
    if (!this.pendingVisibleResume || !this.userWantsPlayback || this.notAllowed || this.visibleResumeUsed) {
      this.pendingVisibleResume = false
      return false
    }
    this.pendingVisibleResume = false
    this.visibleResumeUsed = true
    return true
  }

  shouldRetryUnexpectedPause(readyState: number): boolean {
    if (!this.userWantsPlayback || this.notAllowed) return false
    if (readyState < 3 && this.unexpectedPauseAttempts < MAX_UNEXPECTED_PAUSE_RETRIES) {
      this.unexpectedPauseAttempts += 1
      return true
    }
    return false
  }

  shouldShowResolveError(error: string, loading: boolean): boolean {
    if (!error || loading) return false
    if (!this.userWantsPlayback || this.notAllowed) return true
    return this.exhausted
  }

  fullReset() {
    this.userWantsPlayback = false
    this.lastSongId = null
    this.pendingSeek = null
    this.recoveryAttempts = 0
    this.unexpectedPauseAttempts = 0
    this.awaitingRecovery = false
    this.exhausted = false
    this.notAllowed = false
    this.pendingVisibleResume = false
    this.visibleResumeUsed = false
  }
}
