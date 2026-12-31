const vowels = { 'அ':'a','ஆ':'aa','இ':'i','ஈ':'ee','உ':'u','ஊ':'oo','எ':'e','ஏ':'ae','ஐ':'ai','ஒ':'o','ஓ':'oh','ஔ':'au' };
const consonants = { 'க':'k','ங':'ng','ச':'s','ஞ':'nj','ட':'t','ண':'n','த':'th','ந':'n','ப':'p','ம':'m','ய':'y','ர':'r','ல':'l','வ':'v','ழ':'zh','ள':'l','ற':'r','ன':'n','ஜ':'j','ஷ':'sh','ஸ':'s','ஹ':'h','ஶ':'sh' };
const marks = { 'ா':'aa','ி':'i','ீ':'ee','ு':'u','ூ':'oo','ெ':'e','ே':'ae','ை':'ai','ொ':'o','ோ':'oh','ௌ':'au','்':'' };
export function romanTamil(text) {
  const chars = Array.from(String(text || '').normalize('NFC'));
  let result = '';
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (Object.hasOwn(consonants, c)) {
      const next = chars[i+1];
      result += consonants[c] + (Object.hasOwn(marks, next) ? (i++, marks[next]) : 'a');
    } else result += vowels[c] ?? (c === 'ஃ' ? 'h' : c);
  }
  return result;
}
export function speechText(mode, text) {
  return mode === 'tanglish' ? romanTamil(text) : String(text || '');
}
