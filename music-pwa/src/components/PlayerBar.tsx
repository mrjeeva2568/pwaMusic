import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle, ChevronDown, ListMusic, Mic2, Music2, Pause, Play, Repeat2, RotateCw,
  Shuffle, SkipBack, SkipForward, Sparkles, Volume2, VolumeX, X,
} from 'lucide-react'
import { previousShouldRestart } from '../player/transport'
import { StreamRecoveryController, type InitialSeekTarget } from '../player/streamRecovery'
import { getArtwork, getArtistNames, getSongLyrics, type Quality, type SaavnLyrics, type SaavnSong } from '../services/jiosaavn'

export type RepeatMode = 'off' | 'all' | 'one'

interface PlayerBarProps {
  song: SaavnSong | null
  streamUrl: string
  loading: boolean
  error: string
  playToken: number
  replayToken: number
  initialSeek?: InitialSeekTarget | null
  volume: number
  quality: Quality
  shuffle: boolean
  repeat: RepeatMode
  canPrevious: boolean
  canNext: boolean
  queue: SaavnSong[]
  currentIndex: number | null
  onRetry: (bypassCache?: boolean) => void
  onPrevious: () => void
  onNext: () => void
  onEnded: () => void
  onPlaySimilar: (song: SaavnSong) => void
  onQueueItem: (index: number) => void
  onClearQueue: () => void
  onRemoveQueueItem: (index: number) => void
  onStarted: () => void
  onInitialSeekConsumed?: () => void
  onPositionChange?: (position: number) => void
  onPrefetchNext?: () => void
  onVolumeChange: (volume: number) => void
  onQualityChange: (quality: Quality) => void
  onShuffleToggle: () => void
  onRepeatCycle: () => void
}

function timeLabel(value: number) {
  if (!Number.isFinite(value) || value < 0) return '0:00'
  return Math.floor(value / 60) + ':' + String(Math.floor(value % 60)).padStart(2, '0')
}

function updateMediaPosition(audio: HTMLAudioElement) {
  if (!('mediaSession' in navigator)) return
  try {
    const duration = audio.duration
    if (Number.isFinite(duration) && duration > 0) {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: audio.playbackRate,
        position: Math.min(audio.currentTime, duration),
      })
    }
  } catch {
    // Position state is optional and some browsers reject incomplete media metadata.
  }
}

function setMediaAction(action: MediaSessionAction, handler: MediaSessionActionHandler | null) {
  if (!('mediaSession' in navigator)) return
  try {
    navigator.mediaSession.setActionHandler(action, handler)
  } catch {
    // Individual Media Session actions are not implemented by every browser.
  }
}

export function PlayerBar(props: PlayerBarProps) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const fullPlayerRef = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [localError, setLocalError] = useState('')
  const [buffering, setBuffering] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [panelTab, setPanelTab] = useState<'queue' | 'lyrics'>('queue')
  const [lyrics, setLyrics] = useState<SaavnLyrics | null>(null)
  const [lyricsLoading, setLyricsLoading] = useState(false)
  const [lyricsError, setLyricsError] = useState('')
  const playAttemptRef = useRef<Promise<void> | null>(null)
  const playAttemptSequence = useRef(0)
  const startedStreamRef = useRef('')
  const controllerRef = useRef<StreamRecoveryController | null>(null)
  if (!controllerRef.current) {
    controllerRef.current = new StreamRecoveryController()
  }
  const recovery = controllerRef.current
  const stallTimerRef = useRef<number | null>(null)
  const recoveryTimerRef = useRef<number | null>(null)
  const prefetchedForSongRef = useRef<string | null>(null)
  const [recovering, setRecovering] = useState(false)
  const callbacksRef = useRef({
    onPrevious: props.onPrevious,
    onNext: props.onNext,
    onRetry: props.onRetry,
    onInitialSeekConsumed: props.onInitialSeekConsumed,
  })
  callbacksRef.current = {
    onPrevious: props.onPrevious,
    onNext: props.onNext,
    onRetry: props.onRetry,
    onInitialSeekConsumed: props.onInitialSeekConsumed,
  }
  const artwork = props.song ? getArtwork(props.song, '500x500') : undefined
  const showResolveError = recovery.shouldShowResolveError(props.error, props.loading) && !recovering
  const reportedError = localError || (showResolveError ? props.error : '')
  const active = Boolean(props.streamUrl) && !props.loading

  const clearStallTimer = useCallback(() => {
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current)
      stallTimerRef.current = null
    }
  }, [])

  const clearRecoveryTimer = useCallback(() => {
    if (recoveryTimerRef.current !== null) {
      window.clearTimeout(recoveryTimerRef.current)
      recoveryTimerRef.current = null
    }
  }, [])

  const userInitiatedPauseRef = useRef(false)

  const attemptPlay = useCallback(async (force = false, stayPausedOnAnyReject = false) => {
    const audio = audioRef.current
    if (!audio || (!audio.paused && !force) || playAttemptRef.current) return
    const sequence = playAttemptSequence.current
    let attempt: Promise<void>
    try {
      attempt = audio.play()
    } catch (reason) {
      if (import.meta.env.DEV) console.debug('[PlayerBar] audio.play sync error:', reason)
      if (sequence === playAttemptSequence.current) {
        const notAllowed = reason instanceof DOMException && reason.name === 'NotAllowedError'
        recovery.onPlayRejected(notAllowed, stayPausedOnAnyReject)
        setRecovering(false)
        setLocalError(notAllowed
          ? 'Tap Play to allow playback in this browser.'
          : 'Playback could not start. Check your connection and retry the stream.')
      }
      return
    }
    playAttemptRef.current = attempt
    try {
      await attempt
      if (sequence === playAttemptSequence.current) {
        setLocalError('')
        setRecovering(false)
        recovery.onPlaySuccess()
      }
    } catch (reason) {
      if (sequence !== playAttemptSequence.current || (reason instanceof DOMException && reason.name === 'AbortError')) return
      if (import.meta.env.DEV) console.debug('[PlayerBar] audio.play rejected:', reason)
      const notAllowed = reason instanceof DOMException && reason.name === 'NotAllowedError'
      recovery.onPlayRejected(notAllowed, stayPausedOnAnyReject)
      setRecovering(false)
      setLocalError(notAllowed
        ? 'The stream is ready. Tap Play to allow playback in this browser.'
        : 'Playback could not start. Check your connection and retry the stream.')
    } finally {
      if (playAttemptRef.current === attempt) playAttemptRef.current = null
    }
  }, [recovery])

  const triggerStreamRecovery = useCallback((reason: string, immediate = false) => {
    if (!props.song?.id) return
    clearStallTimer()
    clearRecoveryTimer()
    const currentPos = audioRef.current?.currentTime
    const plan = recovery.scheduleRecovery(currentPos)
    if (plan.exhausted) {
      if (import.meta.env.DEV) console.debug('[PlayerBar] recovery exhausted:', reason)
      setRecovering(false)
      setLocalError('Stream interrupted. Check your connection and tap Retry.')
      return
    }
    if (!plan.scheduled) return
    const delayMs = immediate ? 0 : plan.delayMs
    setLocalError('')
    setRecovering(true)
    if (import.meta.env.DEV) console.debug(`[PlayerBar] scheduling recovery #${plan.attempt} in ${delayMs}ms (${reason})`)
    const targetSongId = props.song.id
    recoveryTimerRef.current = window.setTimeout(() => {
      recoveryTimerRef.current = null
      if (!recovery.userWantsPlayback || recovery.lastSongId !== targetSongId) {
        setRecovering(false)
        return
      }
      if (audioRef.current && audioRef.current.currentTime > 0) {
        recovery.onPositionCaptured(audioRef.current.currentTime)
      }
      callbacksRef.current.onRetry(true)
    }, delayMs)
  }, [clearRecoveryTimer, clearStallTimer, props.song?.id, recovery])

  const handleManualRetry = useCallback(() => {
    clearStallTimer()
    clearRecoveryTimer()
    if (audioRef.current && audioRef.current.currentTime > 0) {
      recovery.onPositionCaptured(audioRef.current.currentTime)
    }
    recovery.onManualRetry()
    setLocalError('')
    setRecovering(true)
    callbacksRef.current.onRetry(true)
  }, [clearRecoveryTimer, clearStallTimer, recovery])

  useEffect(() => {
    if (props.loading || !props.error || !props.song?.id) return
    if (recovery.userWantsPlayback && !recovery.notAllowed && !recovery.exhausted) {
      triggerStreamRecovery('resolve-error')
    } else if (recovery.exhausted) {
      setRecovering(false)
    }
  }, [props.error, props.loading, props.song?.id, recovery, triggerStreamRecovery])

  useEffect(() => {
    const handleOnline = () => {
      if (!props.loading && audioRef.current?.paused && recovery.onOnline()) {
        triggerStreamRecovery('online-resume', true)
      }
    }
    const resumePending = () => {
      if (recovery.shouldResumeOnOnline() && !props.loading && audioRef.current?.paused) {
        triggerStreamRecovery('visibility-resume', true)
      }
    }
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      if (audioRef.current?.paused && recovery.consumeVisibleResume()) {
        void attemptPlay(false, true)
        return
      }
      resumePending()
    }
    window.addEventListener('online', handleOnline)
    window.addEventListener('focus', resumePending)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('focus', resumePending)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [attemptPlay, props.loading, recovery, triggerStreamRecovery])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    playAttemptSequence.current += 1
    playAttemptRef.current = null
    clearStallTimer()

    const result = recovery.syncStream({
      songId: props.song?.id ?? null,
      streamUrl: props.streamUrl,
      playToken: props.playToken,
      initialSeek: props.initialSeek ?? null,
      audioCurrentTime: audio.currentTime,
    })

    if (result.action === 'full_reset') {
      clearRecoveryTimer()
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      setPlaying(false)
      setRecovering(false)
      setLocalError('')
      setCurrentTime(0)
      setDuration(0)
      startedStreamRef.current = ''
      prefetchedForSongRef.current = null
      return
    }

    if (result.action === 'preserve_pending') {
      // Keep position, retry count, and playback intent while resolving a fresh URL.
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      setPlaying(false)
      startedStreamRef.current = ''
      if (result.isNewSong) {
        clearRecoveryTimer()
        setRecovering(false)
        setLocalError('')
        prefetchedForSongRef.current = null
        const restoredPos =
          props.initialSeek && props.song?.id === props.initialSeek.songId && props.initialSeek.position > 0
            ? props.initialSeek.position
            : 0
        setCurrentTime(restoredPos)
        setDuration(
          restoredPos > 0
            ? (props.song?.duration && props.song.duration > 0 ? Math.max(props.song.duration, restoredPos) : restoredPos)
            : 0,
        )
      }
      return
    }

    clearRecoveryTimer()
    setRecovering(false)
    if (result.consumeInitialSeek) {
      callbacksRef.current.onInitialSeekConsumed?.()
    }
    if (result.isNewSong) {
      prefetchedForSongRef.current = null
      const seekPos = result.seekTo ?? 0
      setCurrentTime(seekPos)
      setDuration(
        seekPos > 0
          ? (props.song?.duration && props.song.duration > 0 ? Math.max(props.song.duration, seekPos) : seekPos)
          : 0,
      )
    }
    startedStreamRef.current = ''
    setLocalError('')
    audio.pause()
    audio.load()
    if (result.shouldPlay) void attemptPlay()
  }, [attemptPlay, clearRecoveryTimer, clearStallTimer, props.initialSeek, props.streamUrl, props.playToken, props.song?.duration, props.song?.id, recovery])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio || props.replayToken === 0 || !props.streamUrl) return
    audio.currentTime = 0
    setCurrentTime(0)
    void attemptPlay(true)
  }, [attemptPlay, props.replayToken, props.streamUrl])

  useEffect(() => {
    const audio = audioRef.current
    if (audio) audio.volume = props.volume
  }, [props.volume])

  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    if (!props.song || !('MediaMetadata' in window)) {
      try {
        navigator.mediaSession.metadata = null
        navigator.mediaSession.playbackState = 'none'
        navigator.mediaSession.setPositionState()
      } catch {
        // Optional
      }
      return
    }
    const metadata = new MediaMetadata({
      title: props.song.name,
      artist: getArtistNames(props.song),
      album: props.song.album?.name ?? 'JioSaavn',
      artwork: (props.song.image ?? [])
        .filter((image) => Boolean(image.url))
        .map((image) => ({ src: image.url, sizes: image.quality }))
        .filter((image, index, all) => all.findIndex((candidate) => candidate.src === image.src) === index),
    })
    try {
      navigator.mediaSession.metadata = metadata
    } catch {
      // Optional
    }
  }, [props.song])

  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    try {
      navigator.mediaSession.playbackState = props.song ? (playing ? 'playing' : 'paused') : 'none'
    } catch {
      // Optional
    }
  }, [playing, props.song])

  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    setMediaAction('play', () => {
      recovery.onUserPlay()
      void attemptPlay()
    })
    setMediaAction('pause', () => {
      recovery.onUserPause()
      clearRecoveryTimer()
      setRecovering(false)
      userInitiatedPauseRef.current = true
      audioRef.current?.pause()
    })
    setMediaAction('previoustrack', () => callbacksRef.current.onPrevious())
    setMediaAction('nexttrack', () => callbacksRef.current.onNext())
    setMediaAction('seekto', (event) => {
      if (event.seekTime !== undefined && Number.isFinite(event.seekTime) && audioRef.current) {
        audioRef.current.currentTime = Math.max(0, Math.min(event.seekTime, audioRef.current.duration || event.seekTime))
      }
    })
    setMediaAction('seekbackward', (event) => {
      const audio = audioRef.current
      if (audio) audio.currentTime = Math.max(0, audio.currentTime - (event.seekOffset ?? 10))
    })
    setMediaAction('seekforward', (event) => {
      const audio = audioRef.current
      if (audio) audio.currentTime = Math.min(audio.duration || Infinity, audio.currentTime + (event.seekOffset ?? 10))
    })
    return () => {
      for (const action of ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto', 'seekbackward', 'seekforward'] as MediaSessionAction[]) {
        setMediaAction(action, null)
      }
    }
  }, [attemptPlay])

  useEffect(() => {
    if (!expanded || panelTab !== 'lyrics' || !props.song?.id) return
    const controller = new AbortController()
    setLyricsLoading(true)
    setLyricsError('')
    setLyrics(null)
    void getSongLyrics(props.song.id, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setLyrics(data)
      })
      .catch((reason) => {
        if (!controller.signal.aborted) {
          setLyricsError(reason instanceof Error ? reason.message : 'Lyrics could not be loaded.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLyricsLoading(false)
      })
    return () => controller.abort()
  }, [expanded, panelTab, props.song?.id])

  useEffect(() => {
    if (!expanded) return
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setExpanded(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [expanded])

  useEffect(() => {
    if (!expanded) return
    const bodyOverflow = document.body.style.overflow
    const documentOverflow = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = bodyOverflow
      document.documentElement.style.overflow = documentOverflow
    }
  }, [expanded])

  useEffect(() => {
    if (!expanded) return
    const frame = window.requestAnimationFrame(() => {
      if (fullPlayerRef.current) fullPlayerRef.current.scrollTop = 0
      fullPlayerRef.current?.querySelector<HTMLButtonElement>('[aria-label="Close full player"]')?.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [expanded])

  function handlePrevious() {
    const audio = audioRef.current
    if (audio && previousShouldRestart(audio.currentTime)) {
      audio.currentTime = 0
      setCurrentTime(0)
      return
    }
    props.onPrevious()
  }

  function togglePlayback() {
    const audio = audioRef.current
    if (!audio || !active) return
    if (audio.paused) {
      recovery.onUserPlay()
      void attemptPlay()
    } else {
      recovery.onUserPause()
      clearRecoveryTimer()
      setRecovering(false)
      userInitiatedPauseRef.current = true
      audio.pause()
    }
  }

  function seek(value: number) {
    if (audioRef.current) audioRef.current.currentTime = value
  }

  function progress(label: string) {
    return <div className="flex w-full items-center gap-2 text-[10px] tabular-nums text-[#7d8580]">
      <span className="w-9 text-right">{timeLabel(currentTime)}</span>
      <input aria-label={label} type="range" min="0" max={duration || 0} step="1" value={Math.min(currentTime, duration || 0)} disabled={!duration} onChange={(event) => seek(Number(event.currentTarget.value))} className="h-1 min-w-16 flex-1 cursor-pointer accent-[#b5ef68] disabled:cursor-default" />
      <span className="w-9">{timeLabel(duration)}</span>
    </div>
  }

  function transport(size: 'compact' | 'large' = 'compact') {
    const large = size === 'large'
    return <div className={'flex items-center ' + (large ? 'gap-5' : 'gap-2')}>
      <button type="button" onClick={props.onShuffleToggle} aria-label="Toggle shuffle" aria-pressed={props.shuffle} className={'grid place-items-center rounded-full transition ' + (large ? 'size-12' : 'size-9') + (props.shuffle ? ' text-[#b5ef68]' : ' text-[#758079] hover:text-white')}><Shuffle size={large ? 19 : 16} /></button>
      <button type="button" onClick={handlePrevious} disabled={!props.canPrevious && !previousShouldRestart(currentTime)} aria-label="Previous track" className={'grid place-items-center rounded-full text-[#d2d8d2] transition hover:text-white disabled:cursor-not-allowed disabled:opacity-30 ' + (large ? 'size-12' : 'size-9')}><SkipBack size={large ? 22 : 18} fill="currentColor" /></button>
      <button type="button" disabled={!active} onClick={togglePlayback} aria-label={playing ? 'Pause playback' : 'Play playback'} className={'grid place-items-center rounded-full bg-[#b5ef68] text-[#17220e] transition hover:scale-105 hover:bg-[#caf58f] disabled:cursor-not-allowed disabled:opacity-40 ' + (large ? 'size-16' : 'size-10')}>
        {playing ? <Pause size={large ? 24 : 17} fill="currentColor" /> : <Play size={large ? 24 : 17} fill="currentColor" className="ml-0.5" />}
      </button>
      <button type="button" onClick={props.onNext} disabled={!props.canNext} aria-label="Next track" className={'grid place-items-center rounded-full text-[#d2d8d2] transition hover:text-white disabled:cursor-not-allowed disabled:opacity-30 ' + (large ? 'size-12' : 'size-9')}><SkipForward size={large ? 22 : 18} fill="currentColor" /></button>
      <button type="button" onClick={props.onRepeatCycle} aria-label={'Repeat mode: ' + props.repeat} aria-pressed={props.repeat !== 'off'} className={'grid place-items-center rounded-full transition ' + (large ? 'size-12' : 'size-9') + (props.repeat !== 'off' ? ' text-[#b5ef68]' : ' text-[#758079] hover:text-white')}><Repeat2 size={large ? 19 : 16} /><span className="sr-only">{props.repeat === 'one' ? 'one' : ''}</span></button>
    </div>
  }

  return <>
    {/* The app keeps one audio element mounted while sections and player surfaces change. */}
    <audio
      ref={audioRef}
      src={props.streamUrl || undefined}
      preload="none"
      onLoadStart={() => setBuffering(false)}
      onPlay={() => {
        setPlaying(true)
        setLocalError('')
        clearStallTimer()
        if (props.streamUrl && startedStreamRef.current !== props.streamUrl) {
          startedStreamRef.current = props.streamUrl
          props.onStarted()
        }
      }}
      onPause={(event) => {
        const audio = event.currentTarget
        setPlaying(false)
        setBuffering(false)
        clearStallTimer()
        if (recovery.pendingSeek === null && audio.currentTime > 0) {
          props.onPositionChange?.(audio.currentTime)
        }
        const wasUser = userInitiatedPauseRef.current
        userInitiatedPauseRef.current = false
        if (!wasUser && recovery.userWantsPlayback && !audio.ended) {
          if (import.meta.env.DEV) {
            console.debug('[PlayerBar] unexpected pause', {
              readyState: audio.readyState,
              networkState: audio.networkState,
              visibilityState: document.visibilityState,
              currentTime: audio.currentTime,
              error: audio.error,
            })
          }
          if (recovery.shouldRetryUnexpectedPause(audio.readyState)) {
            triggerStreamRecovery('unexpected-pause-low-readyState')
          } else if (audio.readyState >= 3) {
            const armed = recovery.onBufferedUnexpectedPause(document.visibilityState === 'hidden')
            if (import.meta.env.DEV) {
              console.debug('[PlayerBar] buffered unexpected pause', {
                armedVisibleResume: armed,
                visibilityState: document.visibilityState,
                readyState: audio.readyState,
              })
            }
          }
        }
      }}
      onWaiting={() => {
        setBuffering(true)
        if (recovery.userWantsPlayback && stallTimerRef.current === null) {
          stallTimerRef.current = window.setTimeout(() => {
            stallTimerRef.current = null
            triggerStreamRecovery('waiting-timeout-10s')
          }, 10_000)
        }
      }}
      onStalled={() => {
        setBuffering(true)
        if (recovery.userWantsPlayback && stallTimerRef.current === null) {
          stallTimerRef.current = window.setTimeout(() => {
            stallTimerRef.current = null
            triggerStreamRecovery('stalled-timeout-10s')
          }, 10_000)
        }
      }}
      onCanPlay={() => { setBuffering(false); clearStallTimer() }}
      onPlaying={() => { setBuffering(false); clearStallTimer(); setRecovering(false); recovery.onPlaySuccess() }}
      onTimeUpdate={(event) => {
        const audio = event.currentTarget
        clearStallTimer()
        setCurrentTime(audio.currentTime)
        updateMediaPosition(audio)
        if (recovery.pendingSeek === null) {
          props.onPositionChange?.(audio.currentTime)
        }
        if (
          props.song?.id &&
          audio.duration > 0 &&
          audio.duration - audio.currentTime <= 20 &&
          prefetchedForSongRef.current !== props.song.id
        ) {
          prefetchedForSongRef.current = props.song.id
          props.onPrefetchNext?.()
        }
      }}
      onLoadedMetadata={(event) => {
        const audio = event.currentTarget
        if (recovery.pendingSeek !== null && Number.isFinite(audio.duration) && audio.duration > 0) {
          audio.currentTime = Math.min(recovery.pendingSeek, audio.duration)
          recovery.clearPendingSeek()
        }
        setDuration(audio.duration || 0)
        setCurrentTime(audio.currentTime || 0)
        updateMediaPosition(audio)
      }}
      onDurationChange={(event) => { setDuration(event.currentTarget.duration || 0); updateMediaPosition(event.currentTarget) }}
      onError={(event) => {
        if (!props.streamUrl) return
        setBuffering(false)
        clearStallTimer()
        const code = event.currentTarget.error?.code
        if (import.meta.env.DEV) console.debug('[PlayerBar] audio error', { code, error: event.currentTarget.error })
        if (code === MediaError.MEDIA_ERR_ABORTED) return
        if (recovery.userWantsPlayback && !recovery.exhausted) {
          triggerStreamRecovery('audio-error-' + String(code ?? 'unknown'))
          return
        }
        const message = code === MediaError.MEDIA_ERR_NETWORK
          ? 'The network interrupted this stream. Retry to request a fresh URL.'
          : code === MediaError.MEDIA_ERR_DECODE
            ? 'This browser could not decode the stream. Try another quality or track.'
            : code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
              ? 'This stream URL may have expired or is unavailable. Retry to request a fresh URL.'
              : 'This stream is unavailable. Check your connection, then retry the fresh URL.'
        setLocalError(message)
      }}
      onEnded={() => {
        clearStallTimer()
        const audio = audioRef.current
        if (props.repeat === 'one' && audio) {
          audio.currentTime = 0
          void attemptPlay(true)
        } else {
          recovery.onNaturalEnded()
          props.onEnded()
        }
      }}
      className="sr-only"
      aria-label="JioSaavn audio stream"
    />

    <footer className="fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 border-t border-white/[0.09] bg-[#101412]/[0.97] shadow-[0_-18px_55px_rgba(0,0,0,.32)] backdrop-blur-2xl lg:bottom-0">
      <div className="px-3 pt-1.5 lg:hidden">{progress('Mobile seek position')}</div>
      <div className="mx-auto flex max-w-[1500px] items-center gap-2 px-2.5 py-2 sm:gap-4 sm:px-6 sm:py-3 lg:grid lg:grid-cols-[minmax(180px,1fr)_minmax(260px,1.3fr)_minmax(210px,1fr)] lg:gap-6 lg:px-10">
        <button type="button" onClick={() => setExpanded(true)} aria-label={props.song ? 'Open full player for ' + props.song.name : 'Open player'} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl p-1 text-left transition hover:bg-white/[0.035] sm:gap-3 lg:flex-none">
          <div className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-white/[0.06] sm:size-12">{artwork ? <img src={artwork} alt="" className="size-full object-cover" /> : <Music2 size={19} className="text-[#78827b]" />}</div>
          <span className="min-w-0"><span className="block truncate text-xs font-semibold text-[#f0f3ef] sm:text-sm">{props.song?.name || 'Choose a song'}</span><span className="mt-0.5 block truncate text-[10px] text-[#929a95] sm:text-xs">{props.song ? getArtistNames(props.song) : 'JioSaavn browser stream'}</span></span>
        </button>

        <div className="flex shrink-0 items-center gap-1 lg:flex-col lg:gap-1">
          <div className="hidden lg:block">{transport()}</div>
          <div className="hidden w-full lg:block">{progress('Seek position')}</div>
          <div className="flex items-center gap-1 lg:hidden">
            {(props.loading || buffering) && <span className="grid size-8 place-items-center text-[#b5ef68]" role="status" aria-label={buffering ? 'Buffering stream' : 'Resolving stream'}><RotateCw size={15} className="animate-spin" /></span>}
            <button type="button" disabled={!active} onClick={togglePlayback} aria-label={playing ? 'Pause playback' : 'Play playback'} className="grid size-10 place-items-center rounded-full bg-[#b5ef68] text-[#17220e] disabled:opacity-40">{playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}</button>
            <button type="button" onClick={props.onNext} disabled={!props.canNext} aria-label="Next track" className="grid size-10 place-items-center rounded-full text-[#d5dad6] disabled:opacity-30"><SkipForward size={18} fill="currentColor" /></button>
            <button type="button" onClick={() => setExpanded(true)} aria-label="Open full player" className="grid size-10 place-items-center rounded-full text-[#9ca49f]"><ListMusic size={18} /></button>
          </div>
        </div>

        <div className="hidden min-w-0 items-center justify-end gap-3 lg:flex">
          {(props.loading || buffering) && <span role="status" className="flex items-center gap-1.5 text-[10px] text-[#d9f6b5]"><RotateCw size={13} className="animate-spin" /> {props.loading ? 'Resolving' : 'Buffering'}</span>}
          {reportedError && <button type="button" onClick={handleManualRetry} title={reportedError} className="flex max-w-44 items-center gap-1.5 truncate text-[10px] text-rose-200"><AlertCircle size={14} className="shrink-0" /> Retry stream</button>}
          <label className="sr-only" htmlFor="player-quality">Stream quality</label>
          <select id="player-quality" aria-label="Stream quality" value={props.quality} onChange={(event) => props.onQualityChange(event.currentTarget.value as Quality)} className="max-w-24 rounded-lg border border-white/10 bg-[#101612] px-2 py-1.5 text-[10px] text-[#bdc5bf] outline-none focus:border-[#b5ef68]/40"><option value="96kbps">96 kbps</option><option value="160kbps">160 kbps</option><option value="320kbps">320 kbps</option></select>
          <Volume2 size={15} className="text-[#7d8580]" />
          <input aria-label="Volume" type="range" min="0" max="1" step="0.01" value={props.volume} onChange={(event) => props.onVolumeChange(Number(event.currentTarget.value))} className="w-20 cursor-pointer accent-[#b5ef68]" />
          <button type="button" onClick={() => setExpanded(true)} aria-label="Show queue and full player" className="grid size-9 place-items-center rounded-lg text-[#8b948e] hover:bg-white/[0.05] hover:text-white"><ListMusic size={17} /></button>
        </div>
      </div>
      {reportedError && <div className="border-t border-rose-300/10 px-4 py-1.5 text-center text-[10px] text-rose-200 lg:hidden" role="alert"><AlertCircle size={12} className="mr-1 inline" />{reportedError}<button type="button" onClick={handleManualRetry} className="ml-2 underline">Retry</button></div>}
    </footer>

    {expanded && <div ref={fullPlayerRef} className="fixed inset-0 z-50 overflow-y-auto bg-[#080a09] text-[#f3f4ef] animate-fade-in" role="dialog" aria-modal="true" aria-label="Full player">
      <div className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-4 pb-8 pt-[max(1rem,env(safe-area-inset-top))] sm:px-8 lg:px-10">
        <header className="flex items-center justify-between"><button type="button" onClick={() => setExpanded(false)} aria-label="Close full player" className="grid size-11 place-items-center rounded-full border border-white/[0.08] bg-white/[0.035] text-[#b4bcb6] transition hover:bg-white/[0.08] hover:text-white"><ChevronDown size={21} /></button><div className="text-center"><p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-[#78817b]">Now playing</p><p className="mt-1 max-w-52 truncate text-[11px] text-[#d5dbd5]">{props.song?.album?.name || 'JioSaavn'}</p></div><button type="button" onClick={() => setExpanded(false)} aria-label="Close player" className="grid size-11 place-items-center rounded-full text-[#78817b] hover:bg-white/[0.05] hover:text-white"><X size={19} /></button></header>

        <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] content-center gap-8 py-7 lg:grid-cols-[minmax(0,1fr)_minmax(300px,.85fr)] lg:items-center lg:gap-12">
          <section className="mx-auto w-full min-w-0 max-w-[480px]">
            <div className="aspect-square overflow-hidden rounded-[28px] border border-white/[0.08] bg-[#161b17] shadow-[0_35px_100px_rgba(0,0,0,.45)]">
              {artwork ? <img src={artwork} alt={props.song ? 'Artwork for ' + props.song.name : 'Album artwork'} className="size-full object-cover" /> : <div className="grid size-full place-items-center text-[#737d76]"><Music2 size={72} strokeWidth={1} /></div>}
            </div>
            <div className="mt-6 flex items-start gap-3"><div className="min-w-0 flex-1"><h1 className="line-clamp-2 text-xl font-semibold tracking-tight sm:text-2xl">{props.song?.name || 'Choose a song to start'}</h1><p className="mt-2 truncate text-sm text-[#9aa29c]">{props.song ? getArtistNames(props.song) : 'Search JioSaavn to find music'}</p></div><span className="rounded-full border border-[#b5ef68]/15 bg-[#b5ef68]/[0.05] px-2.5 py-1 text-[9px] font-medium uppercase tracking-[0.12em] text-[#d9f6b5]">JioSaavn</span></div>
            <div className="mt-5">{progress('Seek playback position')}</div>
            <div className="mt-5 flex justify-center">{transport('large')}</div>
            <div className="mt-5 flex min-h-8 items-center justify-center gap-2 text-center text-[11px]">
              {props.loading && <span role="status" className="inline-flex items-center gap-2 text-[#d9f6b5]"><RotateCw size={14} className="animate-spin" /> Resolving a fresh stream</span>}
              {!props.loading && buffering && <span role="status" className="inline-flex items-center gap-2 text-[#d9f6b5]"><RotateCw size={14} className="animate-spin" /> Buffering stream</span>}
              {reportedError && <span role="alert" className="inline-flex items-center gap-2 text-rose-200"><AlertCircle size={14} />{reportedError}<button type="button" onClick={handleManualRetry} className="underline">Retry</button></span>}
              {!props.loading && !reportedError && !props.streamUrl && <span className="text-[#778079]">Choose an available track to play</span>}
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              {props.song && <button type="button" onClick={() => props.onPlaySimilar(props.song!)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#b5ef68]/25 bg-[#b5ef68]/[0.08] px-3.5 text-xs font-medium text-[#d9f6b5] transition hover:bg-[#b5ef68]/[0.15]"><Sparkles size={14} /> Play similar</button>}
              <label className="text-[10px] text-[#818a83]" htmlFor="full-player-quality">Quality</label>
              <select id="full-player-quality" aria-label="Stream quality" value={props.quality} onChange={(event) => props.onQualityChange(event.currentTarget.value as Quality)} className="min-h-11 rounded-xl border border-white/10 bg-[#111612] px-3 text-xs text-[#d4dad4] outline-none focus:border-[#b5ef68]/40"><option value="96kbps">96 kbps</option><option value="160kbps">160 kbps</option><option value="320kbps">320 kbps</option></select>
              <div className="flex min-w-40 items-center gap-2"><button type="button" onClick={() => props.onVolumeChange(props.volume === 0 ? 0.65 : 0)} aria-label={props.volume === 0 ? 'Unmute' : 'Mute'} className="grid size-10 place-items-center rounded-full text-[#909991] hover:bg-white/[0.05]">{props.volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}</button><input aria-label="Volume" type="range" min="0" max="1" step="0.01" value={props.volume} onChange={(event) => props.onVolumeChange(Number(event.currentTarget.value))} className="min-w-24 flex-1 cursor-pointer accent-[#b5ef68]" /></div>
            </div>
          </section>

          <section className="mx-auto w-full min-w-0 max-w-[560px] rounded-[24px] border border-white/[0.07] bg-[#101411] p-4 sm:p-5 lg:mx-0">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="flex gap-1 rounded-xl border border-white/[0.06] bg-white/[0.02] p-1" role="tablist" aria-label="Player panel">
                <button type="button" role="tab" aria-selected={panelTab === 'queue'} onClick={() => setPanelTab('queue')} className={'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ' + (panelTab === 'queue' ? 'bg-white/[0.09] text-white' : 'text-[#7d8580] hover:text-white')}><ListMusic size={14} /> Queue ({props.queue.length})</button>
                <button type="button" role="tab" aria-selected={panelTab === 'lyrics'} onClick={() => setPanelTab('lyrics')} className={'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ' + (panelTab === 'lyrics' ? 'bg-white/[0.09] text-white' : 'text-[#7d8580] hover:text-white')}><Mic2 size={14} /> Lyrics</button>
              </div>
              {panelTab === 'queue' && props.queue.length > 0 && <button type="button" onClick={props.onClearQueue} className="min-h-10 rounded-xl px-3 text-[11px] text-[#8e9690] transition hover:bg-white/[0.05] hover:text-white">Clear queue</button>}
            </div>
            {panelTab === 'lyrics' ? (
              <div className="max-h-[min(42dvh,430px)] overflow-y-auto pr-1">
                {!props.song ? (
                  <p className="py-10 text-center text-xs text-[#747d76]">Play a song to view lyrics.</p>
                ) : lyricsLoading ? (
                  <div role="status" className="flex items-center justify-center gap-2 py-10 text-xs text-[#d9f6b5]"><RotateCw size={14} className="animate-spin" /> Loading lyrics...</div>
                ) : lyricsError ? (
                  <p role="alert" className="py-10 text-center text-xs text-rose-200">{lyricsError}</p>
                ) : lyrics?.lyrics ? (
                  <div className="space-y-4">
                    <p className="whitespace-pre-line text-sm leading-7 text-[#d5dbd5]">{lyrics.lyrics.replace(/<br\s*\/?>/gi, '\n')}</p>
                    {lyrics.copyright && <p className="text-[10px] text-[#69736b]">{lyrics.copyright}</p>}
                  </div>
                ) : (
                  <p className="py-10 text-center text-xs text-[#747d76]">Lyrics are not available for this track.</p>
                )}
              </div>
            ) : props.queue.length ? <div className="max-h-[min(42dvh,430px)] space-y-1 overflow-y-auto pr-1">{props.queue.map((item, index) => {
              const itemArtwork = getArtwork(item, '150x150')
              const isCurrent = index === props.currentIndex
              return <div key={item.id + '-' + index} className={'flex items-center gap-2 rounded-xl p-2 ' + (isCurrent ? 'bg-[#b5ef68]/[0.07]' : 'hover:bg-white/[0.035]')}>
                <button type="button" onClick={() => props.onQueueItem(index)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-current={isCurrent ? 'true' : undefined}>
                  <div className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-white/[0.05]">{itemArtwork ? <img src={itemArtwork} alt="" className="size-full object-cover" /> : <Music2 size={16} className="text-[#78817b]" />}</div>
                  <span className="min-w-0"><span className={'block truncate text-xs font-medium ' + (isCurrent ? 'text-[#d9f6b5]' : 'text-[#e2e6e2]')}>{item.name}</span><span className="mt-1 block truncate text-[10px] text-[#828b84]">{getArtistNames(item)}{isCurrent ? ' · Playing' : ''}</span></span>
                </button>
                {!isCurrent && <button type="button" onClick={() => props.onRemoveQueueItem(index)} aria-label={'Remove ' + item.name + ' from queue'} className="grid size-10 shrink-0 place-items-center rounded-lg text-[#768078] hover:bg-rose-300/10 hover:text-rose-200"><X size={15} /></button>}
              </div>
            })}</div> : <div className="rounded-2xl border border-dashed border-white/[0.09] px-4 py-10 text-center"><ListMusic size={20} className="mx-auto text-[#69736b]" /><p className="mt-3 text-xs font-medium text-[#c2c9c3]">Your queue is empty</p><p className="mt-1 text-[10px] text-[#747d76]">Add songs from search or your library.</p></div>}
          </section>
        </div>
      </div>
    </div>}
  </>
}
