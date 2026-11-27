import type { WordCategory } from '../types/game.js';

export interface WordEntry {
  word: string;
  category: Exclude<WordCategory, 'ALL'>;
}

export const WORD_BANK: WordEntry[] = [
  // EVERYDAY (ของใช้ใกล้ตัว)
  { word: 'ร่ม', category: 'EVERYDAY' },
  { word: 'แปรงสีฟัน', category: 'EVERYDAY' },
  { word: 'เข็มทิศ', category: 'EVERYDAY' },
  { word: 'กระเป๋าเป้', category: 'EVERYDAY' },
  { word: 'นาฬิกาทราย', category: 'EVERYDAY' },
  { word: 'แว่นกันแดด', category: 'EVERYDAY' },
  { word: 'พวงกุญแจ', category: 'EVERYDAY' },
  { word: 'หูฟัง', category: 'EVERYDAY' },
  { word: 'ตะเกียง', category: 'EVERYDAY' },
  { word: 'กรรไกร', category: 'EVERYDAY' },
  { word: 'กระเป๋าเดินทาง', category: 'EVERYDAY' },
  { word: 'กล้องส่องทางไกล', category: 'EVERYDAY' },
  { word: 'เทอร์โมมิเตอร์', category: 'EVERYDAY' },
  { word: 'ที่คั่นหนังสือ', category: 'EVERYDAY' },
  { word: 'กระจกเงา', category: 'EVERYDAY' },
  { word: 'จักรยาน', category: 'EVERYDAY' },
  { word: 'เทียนไข', category: 'EVERYDAY' },
  { word: 'หมอนข้าง', category: 'EVERYDAY' },
  { word: 'กีตาร์', category: 'EVERYDAY' },
  { word: 'กล้องถ่ายรูป', category: 'EVERYDAY' },

  // FOOD (อาหารและเครื่องดื่ม)
  { word: 'ครัวซองต์', category: 'FOOD' },
  { word: 'อะโวคาโด', category: 'FOOD' },
  { word: 'แพนเค้ก', category: 'FOOD' },
  { word: 'ราเมน', category: 'FOOD' },
  { word: 'สับปะรด', category: 'FOOD' },
  { word: 'เอสเปรสโซ', category: 'FOOD' },
  { word: 'ป๊อปคอร์น', category: 'FOOD' },
  { word: 'ช็อกโกแลต', category: 'FOOD' },
  { word: 'เกี๊ยวซ่า', category: 'FOOD' },
  { word: 'แตงโม', category: 'FOOD' },
  { word: 'ผัดไทย', category: 'FOOD' },
  { word: 'ส้มตำ', category: 'FOOD' },
  { word: 'น้ำผึ้ง', category: 'FOOD' },
  { word: 'ซูชิ', category: 'FOOD' },
  { word: 'ข้าวเหนียวมะม่วง', category: 'FOOD' },

  // NATURE (ธรรมชาติและสัตว์)
  { word: 'ภูเขาไฟ', category: 'NATURE' },
  { word: 'ธารน้ำแข็ง', category: 'NATURE' },
  { word: 'สายรุ้ง', category: 'NATURE' },
  { word: 'กิ้งก่า', category: 'NATURE' },
  { word: 'ปลาหมึกยักษ์', category: 'NATURE' },
  { word: 'กระบองเพชร', category: 'NATURE' },
  { word: 'น้ำตก', category: 'NATURE' },
  { word: 'เพนกวิน', category: 'NATURE' },
  { word: 'แสงเหนือ', category: 'NATURE' },
  { word: 'หิ่งห้อย', category: 'NATURE' },
  { word: 'ปะการัง', category: 'NATURE' },
  { word: 'สุริยุปราคา', category: 'NATURE' },
  { word: 'ช้าง', category: 'NATURE' },
  { word: 'โลมา', category: 'NATURE' },
  { word: 'ผีเสื้อ', category: 'NATURE' },

  // PLACES (สถานที่)
  { word: 'ประภาคาร', category: 'PLACES' },
  { word: 'ห้องสมุด', category: 'PLACES' },
  { word: 'รถไฟฟ้าใต้ดิน', category: 'PLACES' },
  { word: 'หอดูดาว', category: 'PLACES' },
  { word: 'เรือนกระจก', category: 'PLACES' },
  { word: 'พิพิธภัณฑ์', category: 'PLACES' },
  { word: 'สนามบิน', category: 'PLACES' },
  { word: 'สวนสนุก', category: 'PLACES' },
  { word: 'พิพิธภัณฑ์สัตว์น้ำ', category: 'PLACES' },
  { word: 'ร้านเบเกอรี่', category: 'PLACES' },
  { word: 'ปราสาท', category: 'PLACES' },
  { word: 'โรงภาพยนตร์', category: 'PLACES' },
  { word: 'ท่าเรือ', category: 'PLACES' },
  { word: 'ตลาดน้ำ', category: 'PLACES' },
  { word: 'สนามกีฬา', category: 'PLACES' },

  // CONCEPTS (แนวคิดนามธรรม)
  { word: 'แรงโน้มถ่วง', category: 'CONCEPTS' },
  { word: 'ความคิดถึง', category: 'CONCEPTS' },
  { word: 'เงา', category: 'CONCEPTS' },
  { word: 'เสียงสะท้อน', category: 'CONCEPTS' },
  { word: 'ความเงียบ', category: 'CONCEPTS' },
  { word: 'ความฝัน', category: 'CONCEPTS' },
  { word: 'ปริศนา', category: 'CONCEPTS' },
  { word: 'จังหวะ', category: 'CONCEPTS' },
  { word: 'ความลับ', category: 'CONCEPTS' },
  { word: 'ขอบฟ้า', category: 'CONCEPTS' },
  { word: 'โชคชะตา', category: 'CONCEPTS' },
  { word: 'ความทรงจำ', category: 'CONCEPTS' },
  { word: 'เวลา', category: 'CONCEPTS' },
  { word: 'ภาพลวงตา', category: 'CONCEPTS' },
  { word: 'ความสามัคคี', category: 'CONCEPTS' },
];

export function pickRandomWord(
  category: WordCategory,
  excludeWord?: string | null,
  customWords: string[] = []
): string {
  if (category === 'CUSTOM' && customWords.length > 0) {
    const filteredCustom = excludeWord
      ? customWords.filter((w) => w.toLowerCase() !== excludeWord.toLowerCase())
      : customWords;
    const candidates = filteredCustom.length > 0 ? filteredCustom : customWords;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  const pool =
    category === 'ALL' || category === 'CUSTOM'
      ? WORD_BANK
      : WORD_BANK.filter((entry) => entry.category === category);

  const filtered = excludeWord
    ? pool.filter((entry) => entry.word.toLowerCase() !== excludeWord.toLowerCase())
    : pool;

  const candidates = filtered.length > 0 ? filtered : pool;
  const idx = Math.floor(Math.random() * candidates.length);
  return candidates[idx].word;
}
