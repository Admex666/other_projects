/**
 * VitaSteps Kitérő — Audio Lejátszó, MediaSession API & Web Speech TTS Fallback (ES Module)
 */

import { state, CUSTOM_TEST_ROUTE_KEY } from './state.js';
import { showToast, showScreen } from './ui.js';
import { trackKiteroEvent } from './tracking.js';
import { isStopLocked, openPaywallModal } from './paywall.js';

export function setupAudioDeck() {
  const tabHook = document.getElementById('tab-audio-hook');
  const tabStory = document.getElementById('tab-audio-story');

  if (tabHook && tabStory) {
    tabHook.addEventListener('click', () => {
      tabHook.classList.add('active');
      tabStory.classList.remove('active');
      state.audioMode = 'hook';
      resetAudioProgress();
    });

    tabStory.addEventListener('click', () => {
      tabStory.classList.add('active');
      tabHook.classList.remove('active');
      state.audioMode = 'story';
      resetAudioProgress();
    });
  }

  const hudBtnPlay = document.getElementById('hud-btn-play');
  const storyBtnPlay = document.getElementById('story-btn-play');
  if (hudBtnPlay) hudBtnPlay.addEventListener('click', toggleAudio);
  if (storyBtnPlay) storyBtnPlay.addEventListener('click', toggleAudio);

  const btnSkipBack = document.getElementById('btn-skip-back');
  const btnSkipFwd = document.getElementById('btn-skip-fwd');

  if (btnSkipBack) {
    btnSkipBack.addEventListener('click', () => {
      state.audioElapsedSec = Math.max(0, state.audioElapsedSec - 10);
      if (state.nativeAudio && state.nativeAudio.src) {
        state.nativeAudio.currentTime = state.audioElapsedSec;
      }
      updateAudioProgressUI();
    });
  }

  if (btnSkipFwd) {
    btnSkipFwd.addEventListener('click', () => {
      state.audioElapsedSec = Math.min(state.audioTotalSec, state.audioElapsedSec + 10);
      if (state.nativeAudio && state.nativeAudio.src) {
        state.nativeAudio.currentTime = state.audioElapsedSec;
      }
      updateAudioProgressUI();
    });
  }

  const btnRate = document.getElementById('btn-playback-rate');
  if (btnRate) {
    btnRate.addEventListener('click', () => {
      if (state.playbackRate === 1.0) state.playbackRate = 1.25;
      else if (state.playbackRate === 1.25) state.playbackRate = 1.5;
      else state.playbackRate = 1.0;

      btnRate.textContent = `${state.playbackRate.toFixed(1)}x`;
      if (state.isAudioPlaying) {
        playAudio(state.audioMode);
      }
    });
  }

  const storyTrack = document.getElementById('story-audio-track');
  if (storyTrack) {
    storyTrack.addEventListener('click', (e) => {
      const rect = storyTrack.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      state.audioElapsedSec = Math.round(ratio * state.audioTotalSec);
      if (state.nativeAudio && state.nativeAudio.src) {
        state.nativeAudio.currentTime = state.audioElapsedSec;
      }
      updateAudioProgressUI();
    });
  }

  // Lebegő globális player események
  const globalBtnPlay = document.getElementById('global-btn-play');
  if (globalBtnPlay) globalBtnPlay.addEventListener('click', toggleAudio);

  const globalBtnClose = document.getElementById('global-btn-close');
  if (globalBtnClose) {
    globalBtnClose.addEventListener('click', () => {
      stopAudio();
      hideGlobalPlayer();
    });
  }

  const globalTrackInfo = document.getElementById('global-track-info');
  if (globalTrackInfo) {
    globalTrackInfo.addEventListener('click', () => showScreen('screen-story'));
  }

  const globalBtnStory = document.getElementById('global-btn-story');
  if (globalBtnStory) {
    globalBtnStory.addEventListener('click', () => showScreen('screen-story'));
  }

  // HTML5 nativeAudio eseménykezelők (kizárólag Imre MP3, robotikus WebSpeech nélkül)
  if (state.nativeAudio) {
    state.nativeAudio.addEventListener('ended', onAudioFinished);
    state.nativeAudio.addEventListener('error', (e) => {
      console.warn('Audio betöltési hiba:', e);
      state.isAudioPlaying = false;
      updateAudioPlayIcons();
      showToast('A hangfájl betöltése sikertelen. Próbáld újra!', 'error');
    });
    state.nativeAudio.addEventListener('timeupdate', () => {
      if (state.nativeAudio.duration) {
        state.audioElapsedSec = Math.round(state.nativeAudio.currentTime);
        state.audioTotalSec = Math.round(state.nativeAudio.duration);
        updateAudioProgressUI();
      }
    });
  }
}

export function toggleAudio() {
  if (state.isAudioPlaying) {
    pauseAudio();
  } else {
    playAudio(state.audioMode);
  }
}

export function unlockMobileAudio() {
  if (state.isAudioPlaying || !state.nativeAudio) return;
  try {
    state.nativeAudio.src = 'audio/poi_1_hook.mp3';
    state.nativeAudio.muted = true;
    const playPromise = state.nativeAudio.play();
    if (playPromise !== undefined) {
      playPromise
        .then(() => {
          state.nativeAudio.pause();
          state.nativeAudio.currentTime = 0;
          state.nativeAudio.muted = false;
        })
        .catch(() => {
          state.nativeAudio.muted = false;
        });
    } else {
      state.nativeAudio.muted = false;
    }
  } catch (e) {
    state.nativeAudio.muted = false;
  }
}

export function updateMediaSession(poi) {
  if (!('mediaSession' in navigator) || !poi || !state.tourData) return;
  try {
    const modeLabel = state.audioMode === 'hook' ? 'Felütés' : 'Történet';
    const artworkSrc = poi.photo
      ? new URL(poi.photo, window.location.href).href
      : new URL('assets/icon-512.png', window.location.href).href;
    const iconSrc = new URL('assets/icon-192.png', window.location.href).href;

    navigator.mediaSession.metadata = new MediaMetadata({
      title: `${poi.name} (${modeLabel})`,
      artist: 'VitaSteps Kitérő - Imre narráció',
      album: state.tourData.title || 'A Kisföldalatti Nyomában',
      artwork: [
        { src: artworkSrc, sizes: '512x512', type: 'image/jpeg' },
        { src: iconSrc, sizes: '192x192', type: 'image/png' }
      ]
    });

    navigator.mediaSession.playbackState = state.isAudioPlaying ? 'playing' : 'paused';

    navigator.mediaSession.setActionHandler('play', () => {
      if (!state.isAudioPlaying) playAudio(state.audioMode);
    });
    navigator.mediaSession.setActionHandler('pause', () => {
      if (state.isAudioPlaying) pauseAudio();
    });
    navigator.mediaSession.setActionHandler('seekbackward', (details) => {
      const skipSec = details && details.seekOffset ? details.seekOffset : 10;
      state.audioElapsedSec = Math.max(0, state.audioElapsedSec - skipSec);
      if (state.nativeAudio && state.nativeAudio.src) {
        state.nativeAudio.currentTime = state.audioElapsedSec;
      }
      updateAudioProgressUI();
    });
    navigator.mediaSession.setActionHandler('seekforward', (details) => {
      const skipSec = details && details.seekOffset ? details.seekOffset : 10;
      state.audioElapsedSec = Math.min(state.audioTotalSec, state.audioElapsedSec + skipSec);
      if (state.nativeAudio && state.nativeAudio.src) {
        state.nativeAudio.currentTime = state.audioElapsedSec;
      }
      updateAudioProgressUI();
    });
    navigator.mediaSession.setActionHandler('previoustrack', () => {
      if (state.audioMode === 'story') {
        state.audioMode = 'hook';
        playAudio('hook');
      }
    });
    navigator.mediaSession.setActionHandler('nexttrack', () => {
      if (state.audioMode === 'hook') {
        state.audioMode = 'story';
        playAudio('story');
      }
    });
  } catch (e) {
    console.warn('MediaSession beállítási hiba:', e);
  }
}

export function playAudio(mode) {
  if (!state.tourData) return;
  const poi = state.tourData.pois[state.activeStopIndex];
  if (!poi) return;

  if (isStopLocked(poi)) {
    openPaywallModal('audio_locked');
    return;
  }

  if (poi.id === 1) {
    trackKiteroEvent('stop_1_audio_played', { mode });
  }

  state.audioMode = mode;
  state.fallbackTriggered = false;

  const globalPlayer = document.getElementById('floating-global-player');
  const globalTitle = document.getElementById('global-track-title');
  if (globalPlayer) globalPlayer.style.display = 'flex';
  if (globalTitle) {
    globalTitle.textContent = `${state.activeStopIndex + 1}. ${poi.name} (${mode === 'hook' ? 'Felütés' : 'Történet'})`;
  }

  // Dinamikus audio prefix a túra metaadataiból (pl. "poi_" vagy "test_")
  const isCustom = Boolean(
    poi.is_custom_test ||
    state.tourData.is_custom_test ||
    localStorage.getItem(CUSTOM_TEST_ROUTE_KEY)
  );
  const prefix = state.tourData.audio_prefix || (isCustom ? 'test_' : 'poi_');
  const audioFile = `${prefix}${poi.id}_${mode}.mp3`;
  const audioUrl = `audio/${audioFile}`;

  // Ha már ez a hangfájl van betöltve és szüneteltetve lett
  if (
    state.nativeAudio &&
    state.nativeAudio.src &&
    state.nativeAudio.src.includes(audioFile) &&
    state.nativeAudio.currentTime > 0 &&
    !state.nativeAudio.ended
  ) {
    state.nativeAudio.muted = false;
    state.nativeAudio
      .play()
      .then(() => {
        state.isAudioPlaying = true;
        updateAudioPlayIcons();
        updateMediaSession(poi);
      })
      .catch((err) => {
        console.error('Audio play hiba:', err);
      });
    return;
  }

  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }

  state.nativeAudio.pause();
  state.nativeAudio.muted = false;
  state.nativeAudio.src = audioUrl;
  state.nativeAudio.playbackRate = state.playbackRate;
  state.nativeAudio.load();
  state.nativeAudio
    .play()
    .then(() => {
      state.isAudioPlaying = true;
      updateAudioPlayIcons();
      updateMediaSession(poi);
    })
    .catch((err) => {
      if (err && err.name === 'AbortError') return;
      console.warn('Audio play elutasítva vagy sikertelen:', err);
      state.isAudioPlaying = false;
      updateAudioPlayIcons();
      showToast('Koppints újra a lejátszás elindításához.');
    });
}

export function fallbackWebSpeech(mode) {
  if (!state.tourData) return;
  const poi = state.tourData.pois[state.activeStopIndex];
  if (!poi) return;

  const textToSpeak =
    mode === 'hook'
      ? poi.audio_hook || poi.hook || poi.name
      : poi.audio_story || poi.desc || poi.name;

  const words = textToSpeak.split(/\s+/).length;
  state.audioTotalSec = Math.max(15, Math.round(((words / 140) * 60) / state.playbackRate));

  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    state.activeUtterance = new SpeechSynthesisUtterance(textToSpeak);
    state.activeUtterance.lang = 'hu-HU';
    state.activeUtterance.rate = state.playbackRate;

    const voices = window.speechSynthesis.getVoices();
    const huVoice = voices.find((v) => v.lang.startsWith('hu'));
    if (huVoice) state.activeUtterance.voice = huVoice;

    state.activeUtterance.onend = onAudioFinished;
    state.activeUtterance.onerror = pauseAudio;
    window.speechSynthesis.speak(state.activeUtterance);
  }

  state.isAudioPlaying = true;
  updateAudioPlayIcons();

  clearInterval(state.audioTimer);
  state.audioTimer = setInterval(() => {
    state.audioElapsedSec++;
    updateAudioProgressUI();
    if (state.audioElapsedSec >= state.audioTotalSec) {
      onAudioFinished();
    }
  }, 1000);
}

export function pauseAudio() {
  state.isAudioPlaying = false;
  if ('mediaSession' in navigator) {
    navigator.mediaSession.playbackState = 'paused';
  }
  clearInterval(state.audioTimer);
  if (state.nativeAudio) {
    state.nativeAudio.pause();
  }
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  updateAudioPlayIcons();
}

export function stopAudio() {
  pauseAudio();
  if (state.nativeAudio) {
    state.nativeAudio.currentTime = 0;
  }
  resetAudioProgress();
}

export function hideGlobalPlayer() {
  const globalPlayer = document.getElementById('floating-global-player');
  if (globalPlayer) globalPlayer.style.display = 'none';
}

export function onAudioFinished() {
  pauseAudio();
  state.audioElapsedSec = state.audioTotalSec;
  updateAudioProgressUI();
}

export function resetAudioProgress() {
  state.audioElapsedSec = 0;
  if (state.nativeAudio && state.nativeAudio.src) {
    state.nativeAudio.currentTime = 0;
  }
  updateAudioProgressUI();
}

export function updateAudioPlayIcons() {
  const hudIcon = document.getElementById('hud-audio-icon');
  const storyIcon = document.getElementById('story-play-icon');
  const globalIcon = document.getElementById('global-play-icon');

  const iconName = state.isAudioPlaying ? 'pause' : 'play_arrow';
  if (hudIcon) hudIcon.textContent = iconName;
  if (storyIcon) storyIcon.textContent = iconName;
  if (globalIcon) globalIcon.textContent = iconName;
}

export function updateAudioProgressUI() {
  const hudBar = document.getElementById('hud-audio-bar');
  const storyBar = document.getElementById('story-audio-bar');
  const globalBar = document.getElementById('global-progress-bar');
  const hudCur = document.getElementById('hud-audio-current');
  const hudDur = document.getElementById('hud-audio-duration');
  const storyCur = document.getElementById('story-audio-current');
  const storyDur = document.getElementById('story-audio-duration');
  const globalElapsed = document.getElementById('global-time-elapsed');
  const globalTotal = document.getElementById('global-time-total');

  const pct = state.audioTotalSec > 0 ? (state.audioElapsedSec / state.audioTotalSec) * 100 : 0;
  if (hudBar) hudBar.style.width = `${pct}%`;
  if (storyBar) storyBar.style.width = `${pct}%`;
  if (globalBar) globalBar.style.width = `${pct}%`;

  const curStr = formatTime(state.audioElapsedSec);
  const durStr = formatTime(state.audioTotalSec);

  if (hudCur) hudCur.textContent = curStr;
  if (hudDur) hudDur.textContent = `${durStr} (Imre)`;
  if (storyCur) storyCur.textContent = curStr;
  if (storyDur) storyDur.textContent = `${durStr} (Imre)`;
  if (globalElapsed) globalElapsed.textContent = curStr;
  if (globalTotal) globalTotal.textContent = durStr;
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}
