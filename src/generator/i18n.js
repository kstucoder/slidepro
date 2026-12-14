// src/generator/i18n.js
// Taqdimotdagi doimiy yozuvlar (Reja, Xulosa, Bajardi...) tanlangan tilda.
// Bot tilni "o'zbek" / "rus" / "ingliz" ko'rinishida saqlaydi.

const LABELS = {
  uz: {
    kicker: "TAQDIMOT", agenda: "Reja", conclusion: "XULOSA",
    references: "Foydalanilgan adabiyotlar", thanks: "E'tiboringiz uchun rahmat!",
    student: "Bajardi:", group: "Guruh:", teacher: "Tekshirdi:",
    university: "universiteti", faculty: "fakulteti", department: "kafedrasi", extra: "qo'shimcha jihatlar",
    extraBrief: "mavzusining muhim qo'shimcha tomonlarini yoritadi.",
    refsFallback: [
      "Mavzu bo'yicha asosiy darslik va o'quv adabiyotlari.",
      "Tegishli sohaviy ilmiy maqolalar va nashrlar.",
      "Rasmiy hujjatlar, standartlar va me'yoriy manbalar.",
      "Ishonchli internet manbalari va ochiq akademik bazalar.",
    ],
    refsNote: "Manbalar ro'yxatini aniq talab asosida to'ldirish tavsiya etiladi.",
    promptLang: "o'zbek",
    refsRule: "5-8 ta HAQIQIY, MAVJUD manba APA 7 formatida (40% o'zbek, 60% xorijiy)",
  },
  ru: {
    kicker: "ПРЕЗЕНТАЦИЯ", agenda: "План", conclusion: "ЗАКЛЮЧЕНИЕ",
    references: "Список литературы", thanks: "Спасибо за внимание!",
    student: "Выполнил(а):", group: "Группа:", teacher: "Проверил(а):",
    university: "университет", faculty: "факультет", department: "кафедра", extra: "дополнительные аспекты",
    extraBrief: "— раскрываются важные дополнительные стороны темы.",
    refsFallback: [
      "Основные учебники и учебные пособия по теме.",
      "Научные статьи и публикации в соответствующей области.",
      "Официальные документы, стандарты и нормативные источники.",
      "Надёжные интернет-источники и открытые академические базы.",
    ],
    refsNote: "Список источников рекомендуется уточнить по требованиям.",
    promptLang: "rus (русский)",
    refsRule: "5-8 ta HAQIQIY, MAVJUD manba APA 7 formatida (asosan rus tilidagi va xalqaro manbalar)",
  },
  en: {
    kicker: "PRESENTATION", agenda: "Outline", conclusion: "CONCLUSION",
    references: "References", thanks: "Thank you for your attention!",
    student: "Prepared by:", group: "Group:", teacher: "Supervisor:",
    university: "University", faculty: "Faculty", department: "Department", extra: "additional aspects",
    extraBrief: "— covers important additional aspects of the topic.",
    refsFallback: [
      "Core textbooks and study materials on the topic.",
      "Relevant peer-reviewed articles and publications.",
      "Official documents, standards and regulations.",
      "Reliable online sources and open academic databases.",
    ],
    refsNote: "It is recommended to refine the reference list as required.",
    promptLang: "ingliz (English)",
    refsRule: "5-8 ta HAQIQIY, MAVJUD manba APA 7 formatida (ingliz tilidagi xalqaro manbalar)",
  },
};

function langCode(language) {
  const s = String(language || "").toLowerCase();
  if (/^(ru|rus|рус)/.test(s)) return "ru";
  if (/^(en|ing|eng)/.test(s)) return "en";
  return "uz";
}

function labels(language) { return LABELS[langCode(language)]; }

module.exports = { labels, langCode, LABELS };
