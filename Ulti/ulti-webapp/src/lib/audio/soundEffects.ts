const MUTE_STORAGE_KEY = 'ulti_sound_muted'

let audioCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null
    try {
        if (!audioCtx) {
            const AudioCtx =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
            if (!AudioCtx) return null
            audioCtx = new AudioCtx()
        }
        if (audioCtx.state === 'suspended') {
            void audioCtx.resume().catch(() => {
                // Ignore autoplay policy errors until user interaction
            })
        }
        return audioCtx
    } catch {
        return null
    }
}

export function isSoundMuted(): boolean {
    if (typeof window === 'undefined') return false
    try {
        return window.localStorage.getItem(MUTE_STORAGE_KEY) === 'true'
    } catch {
        return false
    }
}

export function setSoundMuted(muted: boolean): void {
    if (typeof window === 'undefined') return
    try {
        window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false')
    } catch {
        // Ignore localStorage errors
    }
}

export function toggleSoundMuted(): boolean {
    const next = !isSoundMuted()
    setSoundMuted(next)
    return next
}

function playTone(
    freq: number,
    startOffset: number,
    duration: number,
    type: OscillatorType = 'sine',
    gainVal = 0.14,
    endFreq: number | null = null
): void {
    if (typeof window === 'undefined' || isSoundMuted()) return
    try {
        const c = getAudioContext()
        if (!c) return
        const now = c.currentTime + startOffset
        const osc = c.createOscillator()
        const gain = c.createGain()
        osc.type = type
        osc.frequency.setValueAtTime(freq, now)
        if (endFreq !== null) {
            osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration)
        }
        gain.gain.setValueAtTime(0.001, now)
        gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.012)
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration)
        osc.connect(gain)
        gain.connect(c.destination)
        osc.start(now)
        osc.stop(now + duration + 0.02)
    } catch {
        // Never throw if audio is blocked or unavailable
    }
}

function playNoise(
    startOffset: number,
    duration: number,
    filterFreq: number,
    q: number,
    gainVal: number
): void {
    if (typeof window === 'undefined' || isSoundMuted()) return
    try {
        const c = getAudioContext()
        if (!c) return
        const now = c.currentTime + startOffset
        const bufferSize = Math.floor(c.sampleRate * duration)
        if (bufferSize <= 0) return
        const buffer = c.createBuffer(1, bufferSize, c.sampleRate)
        const data = buffer.getChannelData(0)
        for (let i = 0; i < bufferSize; i++) {
            data[i] = Math.random() * 2 - 1
        }

        const src = c.createBufferSource()
        src.buffer = buffer
        const filter = c.createBiquadFilter()
        filter.type = 'bandpass'
        filter.frequency.setValueAtTime(filterFreq, now)
        filter.Q.setValueAtTime(q, now)

        const gain = c.createGain()
        gain.gain.setValueAtTime(gainVal, now)
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration)

        src.connect(filter)
        filter.connect(gain)
        gain.connect(c.destination)
        src.start(now)
    } catch {
        // Never throw if audio is blocked or unavailable
    }
}

export function playCardSlide(): void {
    playNoise(0, 0.11, 1400, 0.9, 0.11)
}

export function playBidPop(): void {
    playTone(523.25, 0, 0.11, 'sine', 0.12)
    playTone(659.25, 0.075, 0.16, 'sine', 0.13)
}

export function playPass(): void {
    playTone(392.0, 0, 0.09, 'sine', 0.08)
    playTone(293.66, 0.07, 0.12, 'sine', 0.07)
}

export function playKontra(): void {
    playTone(440, 0, 0.12, 'triangle', 0.16)
    playTone(659.25, 0.08, 0.22, 'triangle', 0.18)
}

export function playTrumpReveal(): void {
    playTone(523.25, 0, 0.16, 'sine', 0.12)
    playTone(659.25, 0.09, 0.18, 'sine', 0.12)
    playTone(783.99, 0.18, 0.28, 'sine', 0.14)
}

export function playTurnChime(): void {
    playTone(659.25, 0, 0.14, 'sine', 0.11)
    playTone(880.0, 0.1, 0.22, 'sine', 0.12)
}

export function playTrickCollect(): void {
    playNoise(0, 0.14, 1800, 1.1, 0.12)
    playTone(280, 0.04, 0.09, 'sine', 0.08, 180)
}

export function playWinFanfare(): void {
    playTone(523.25, 0, 0.12, 'triangle', 0.13)
    playTone(659.25, 0.1, 0.12, 'triangle', 0.13)
    playTone(783.99, 0.2, 0.14, 'triangle', 0.14)
    playTone(1046.5, 0.31, 0.32, 'triangle', 0.16)
}
