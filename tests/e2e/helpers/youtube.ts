// Original local API/iframe double. No provider media or playback page is read.
export const apiDouble = `
window.YT = { Player: class {
  constructor(mount, options) {
    this.options = options; this.state = -1; this.position = 0; this.started = 0; this.timer = null;
    this.volume = 80; this.muted = false; this.endTimer = null;
    this.iframe = document.createElement('iframe');
    this.iframe.title = 'YouTube test player';
    this.iframe.srcdoc = '<html><body style="margin:0;background:#111;color:white"><button>Play test video</button></body></html>';
    this.iframe.addEventListener('load', () => {
      this.iframe.contentDocument.querySelector('button').onclick = () => { if(this.state === 1) this.pauseVideo(); else this.playVideo(); };
      options.events.onReady({target:this});
    });
    mount.replaceWith(this.iframe);
    (window.__youtubePlayers ??= []).push(this);
  }
  cueVideoById(options) {
    clearTimeout(this.timer); clearTimeout(this.endTimer); this.timer = null; this.endTimer = null;
    this.id = options.videoId; this.position = options.startSeconds ?? 0; this.state = 5;
    this.iframe.dataset.state = 'cued'; this.iframe.dataset.videoId = this.id;
    this.options.events.onStateChange({data:5,target:this});
  }
  loadVideoById(options) {
    clearTimeout(this.timer); clearTimeout(this.endTimer); this.timer = null; this.endTimer = null;
    this.id = options.videoId; this.position = options.startSeconds; this.state = -1;
    this.iframe.dataset.videoId = this.id;
    this.iframe.dataset.loadStart = String(this.position);
    this.options.events.onStateChange({data:-1,target:this});
    this.playVideo();
  }
  playVideo() {
    this.iframe.dataset.playCalls = String(Number(this.iframe.dataset.playCalls ?? 0) + 1);
    if(window.__holdProviderPlay) return;
    if(this.state === 1 || this.timer) return;
    if(window.__blockAutoplayOnce && !this.muted) {
      window.__blockAutoplayOnce = false;
      this.state = -1; // Real widgets can return to UNSTARTED without another CUED event.
      this.options.events.onAutoplayBlocked(); return;
    }
    this.state = 3; this.iframe.dataset.state = 'buffering'; this.options.events.onStateChange({data:3,target:this});
    this.timer = setTimeout(() => {
      this.timer = null; this.state = 1; this.iframe.dataset.state = 'playing';
      this.started = performance.now(); this.options.events.onStateChange({data:1,target:this});
      if(window.__youtubeNaturalEndMs) {
        clearTimeout(this.endTimer);
        this.endTimer = setTimeout(() => { if(this.state === 1) this.finish(); }, window.__youtubeNaturalEndMs);
      }
    }, 180);
  }
  pauseVideo() { clearTimeout(this.timer); clearTimeout(this.endTimer); this.timer = null; if(this.state === 1) this.position = this.getCurrentTime(); this.state = 2; this.iframe.dataset.state = 'paused'; this.options.events.onStateChange({data:2,target:this}); }
  seekTo(position) { this.position = position; this.started = performance.now(); }
  getPlayerState() { return this.state; }
  getCurrentTime() { const current = this.position + (this.state === 1 ? (performance.now()-this.started)/1000 : 0); this.iframe.dataset.position = String(current); return current; }
  getDuration() { return window.__youtubeNaturalEndMs ? 1 : 120; }
  getPlaybackRate() { return 1; }
  getIframe() { return this.iframe; }
  setVolume(volume) { this.volume = volume; this.iframe.dataset.volume = String(volume); }
  getVolume() { return this.volume; }
  mute() { this.muted = true; this.iframe.dataset.muted = 'true'; }
  unMute() { this.muted = false; this.iframe.dataset.muted = 'false'; }
  isMuted() { return this.muted; }
  finish() { clearTimeout(this.timer); clearTimeout(this.endTimer); this.timer = null; this.position = this.getDuration(); this.state = 0; this.options.events.onStateChange({data:0,target:this}); }
  destroy() { clearTimeout(this.timer); clearTimeout(this.endTimer); this.timer = null; this.iframe.remove(); }
}};
window.onYouTubeIframeAPIReady();
`;
