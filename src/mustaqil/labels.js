// src/mustaqil/labels.js
// Mustaqil ish hujjatidagi o'zgarmas yozuvlar (muqova, REJA, adabiyotlar, izohlar)
// buyurtmada tanlangan tilga mos chiqishi uchun.

const LABELS = {
  uz: {
    ministry: ["O'ZBEKISTON RESPUBLIKASI OLIY TA'LIM, FAN VA", "INNOVATSIYALAR VAZIRLIGI"],
    university: "UNIVERSITETI",
    faculty: "FAKULTETI",
    department: "KAFEDRASI",
    workType: "MUSTAQIL ISH",
    topic: "Mavzu:",
    doneBy: "Bajardi:  ",
    group: "Guruh:    ",
    checkedBy: "Tekshirdi:",
    plan: "REJA",
    intro: "Kirish",
    conclusion: "Xulosa",
    references: "FOYDALANILGAN ADABIYOTLAR RO'YXATI",
    chartText: "Grafik",
    figure: (n, t) => `${n}-rasm. ${t}`,
    table: (n, t) => `${n}-jadval. ${t}`,
    formula: (n) => `${n}-formula`,
  },
  ru: {
    ministry: ["МИНИСТЕРСТВО ВЫСШЕГО ОБРАЗОВАНИЯ, НАУКИ И", "ИННОВАЦИЙ РЕСПУБЛИКИ УЗБЕКИСТАН"],
    university: "УНИВЕРСИТЕТ",
    faculty: "ФАКУЛЬТЕТ",
    department: "КАФЕДРА",
    workType: "САМОСТОЯТЕЛЬНАЯ РАБОТА",
    topic: "Тема:",
    doneBy: "Выполнил(а):  ",
    group: "Группа:    ",
    checkedBy: "Проверил(а):",
    plan: "ПЛАН",
    intro: "Введение",
    conclusion: "Заключение",
    references: "СПИСОК ИСПОЛЬЗОВАННОЙ ЛИТЕРАТУРЫ",
    chartText: "График",
    figure: (n, t) => `Рисунок ${n}. ${t}`,
    table: (n, t) => `Таблица ${n}. ${t}`,
    formula: (n) => `формула ${n}`,
  },
  en: {
    ministry: ["MINISTRY OF HIGHER EDUCATION, SCIENCE AND", "INNOVATION OF THE REPUBLIC OF UZBEKISTAN"],
    university: "UNIVERSITY",
    faculty: "FACULTY",
    department: "DEPARTMENT",
    workType: "INDEPENDENT WORK",
    topic: "Topic:",
    doneBy: "Done by:  ",
    group: "Group:    ",
    checkedBy: "Checked by:",
    plan: "PLAN",
    intro: "Introduction",
    conclusion: "Conclusion",
    references: "REFERENCES",
    chartText: "Chart",
    figure: (n, t) => `Figure ${n}. ${t}`,
    table: (n, t) => `Table ${n}. ${t}`,
    formula: (n) => `formula ${n}`,
  },
};

// Botda til "o'zbek" / "rus" / "ingliz" ko'rinishida saqlanadi; kod (uz/ru/en) ham qabul qilinadi.
function langCode(language) {
  const s = String(language || "").trim().toLowerCase();
  if (s === "ru" || s.startsWith("rus") || s.startsWith("рус")) return "ru";
  if (s === "en" || s.startsWith("ingliz") || s.startsWith("eng")) return "en";
  return "uz";
}

function labelsFor(language) {
  return LABELS[langCode(language)];
}

module.exports = { labelsFor, langCode };
