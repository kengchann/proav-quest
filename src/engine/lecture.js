// Lecture timing. A lecture is a list of scenes; each scene says a few sentences, and the picture changes with every sentence.
// A sentence lasts as long as it takes to read aloud at a calm pace. A voice may be a little faster or slower.
const WORDS_PER_SECOND = 2.5, BREATH = 0.6;
export const sayTime = text => Math.max(2, text.trim().split(/\s+/).length / WORDS_PER_SECOND + BREATH);

// King says the lines that start with "King: ". Carol says all others.
const sayer = line => (line.startsWith('King: ') ? { who: 'King', text: line.slice(6) } : { who: 'Carol', text: line });
// Belongs a recording to this text? scripts/record.py stores the same number.
export function textMark(lecture) {
  let h = 5381;
  for (const c of lecture.scenes.flatMap(s => s.say).join('\n')) for (let i = 0; i < c.length; i++) h = (h * 33 + (c.charCodeAt(i) & 255)) % 4294967296;
  return h;
}
// [{ scene, line, who, text, start, secs, from, talk, mouth }], one for every sentence. "line" counts from 1, like "at" in the content.
// "from" is when the voice begins, "talk" how long it speaks. Without a recording they are a good guess.
export function cuesOf(lecture) {
  const v = lecture.voice, lines = lecture.scenes.flatMap((s, scene) => s.say.map((line, i) => ({ scene, line: i + 1, ...sayer(line) })));
  let start = 0;
  return lines.map((c, i) => {
    const rec = v && v.cues[i], end = !v ? start + sayTime(c.text) : i + 1 < lines.length ? v.cues[i + 1][0] : v.secs;
    const cue = { ...c, start, secs: end - start, from: rec ? rec[0] : start, talk: rec ? rec[1] : end - start - BREATH, mouth: rec ? rec[2] : '' };
    start = end;
    return cue;
  });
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
