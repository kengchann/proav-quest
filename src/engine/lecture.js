// Lecture timing. A lecture is a list of scenes; each scene says a few sentences, and the picture changes with every sentence.
// A sentence lasts as long as it takes to read aloud at a calm pace. A voice may be a little faster or slower.
const WORDS_PER_SECOND = 2.5, BREATH = 0.6;
export const sayTime = text => Math.max(2, text.trim().split(/\s+/).length / WORDS_PER_SECOND + BREATH);

// [{ scene, line, text, start, secs }], one for every sentence. "line" counts from 1, like "at" in the content.
export function cuesOf(lecture) {
  let start = 0;
  return lecture.scenes.flatMap((s, scene) => s.say.map((text, i) => {
    const secs = sayTime(text), cue = { scene, line: i + 1, text, start, secs };
    start += secs;
    return cue;
  }));
}
export const lectureTime = lecture => cuesOf(lecture).reduce((sum, c) => sum + c.secs, 0);
export const cueAt = (cues, sec) => Math.max(0, cues.findLastIndex(c => c.start <= sec));
export const timeText = sec => Math.floor(sec / 60) + ':' + String(Math.floor(sec % 60)).padStart(2, '0');

// Is something with these limits on screen during this sentence? Without "to" it stays.
export const onScreen = (x, line) => (x.at || 1) <= line && line <= (x.to ?? Infinity);

export const PICTURES = {
  title: ['big'], net: ['nodes'], layers: ['hot'], wrap: ['parts'], points: ['items'], table: ['rows'], bars: ['items', 'max'], split: ['parts']
};
export const DEVICES = ['laptop', 'phone', 'server', 'switch', 'router', 'ap', 'cloud', 'encoder', 'decoder', 'display', 'camera', 'speaker', 'mixer', 'clock'];
