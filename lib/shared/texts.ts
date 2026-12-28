import type { TextOverrides } from "@handijitcom/app-kit";

/**
 * Every Turkish text the package shows: refusals, quick periods, the totals row, the view and
 * the printed page. A program passes the words it wants changed (`mergeTexts`).
 */
const REPORT_TEXTS = {
  errors: {
    INVALID_REQUEST: "Rapor isteği okunamadı. Raporu yeniden açın.",
    INVALID_FILTER: "{label} geçerli değil.",
    FILTER_REQUIRED: "{label} girilmeden bu rapor hazırlanamaz.",
    INVALID_SORT: "Rapor bu sütuna göre sıralanamaz.",
    INVALID_GROUPING: "Bu gruplama bu raporda yok.",
    INVALID_CURSOR: "Liste değişti; rapor baştan yükleniyor.",
    RESTRICTED: "Bu bilgiyi görme yetkiniz yok.",
    TOTAL_OVERFLOW:
      "Toplam, saklanabilecek en büyük sayıyı aşıyor. Süzgeci daraltıp yeniden deneyin.",
    CANCELLED: "Rapor hazırlanırken iptal edildi.",
    REPORT_NOT_FOUND: "Bu rapor programda yok.",
    NOT_FOUND: "Kayıt bulunamadı; silinmiş olabilir.",
    NAME_REQUIRED: "Bir ad girin.",
    NAME_TAKEN: "Bu raporda “{name}” adlı bir kayıtlı süzgeç zaten var.",
    INVALID_SCHEDULE: "Zamanlama geçerli değil: {reason}",
    INVALID_FORMAT: "Dosya biçimi Excel, CSV ya da PDF olmalı.",
    FOLDER_REQUIRED: "Dosyanın yazılacağı klasörü seçin.",
    INVALID_FOLDER: "Klasörü tam yoluyla seçin.",
    FILTER_MISMATCH: "Seçilen kayıtlı süzgeç bu rapora ait değil.",
    WRITE_FAILED: "Dosya “{folder}” klasörüne yazılamadı ({reason}).",
  },
  quickRanges: {
    today: "Bugün",
    last7: "Son 7 gün",
    last30: "Son 30 gün",
    last90: "Son 90 gün",
    last365: "Son 365 gün",
    month: "Bu ay",
    lastMonth: "Geçen ay",
    year: "Bu yıl",
    lastYear: "Geçen yıl",
    all: "Tümü",
    custom: "Seçilen tarihler",
  },
  values: {
    yes: "Evet",
    no: "Hayır",
    /** The totals row's first cell. */
    total: "Toplam",
    /** A total over rows in more than one currency or unit that cannot be told apart. */
    mixed: "Birimler karışık",
    /** A period with one end open. */
    open: "…",
    /** The column a report read over several company files adds first. */
    company: "Firma",
  },
  filters: {
    period: "{from} – {to}",
    /** A filter in the printed filter line: "Depo: Merkez". */
    named: "{label}: {value}",
  },
  view: {
    tableLabel: "{title} raporu",
    export: "Dışa aktar",
    exportTitle: "Raporun tamamını Excel'e ya da CSV'ye aktarın (⌘E: Excel)",
    excel: "Excel",
    csv: "CSV",
    exported: "Rapor aktarıldı",
    exportFailed: "Rapor aktarılamadı",
    print: "Yazdır",
    printTitle: "Raporu A4 yatay yazdırın (⌘P)",
    printFailed: "Rapor yazdırılamadı",
    columns: "Sütunlar",
    columnsTitle: "Gösterilecek sütunları seçin",
    grouping: "Gruplama",
    all: "Tümü",
    /** Takes a narrowed period back to every day, in one press. */
    showAll: "Tümünü göster",
    choose: "Seçin",
    ungrouped: "Satır satır",
    period: "Dönem",
    from: "Başlangıç",
    to: "Bitiş",
    totals: "Toplamlar",
    empty: "Bu süzgece uyan kayıt yok",
    emptyHint: "Süzgeci genişletin ya da dönemi değiştirin.",
    required: "{label} girin",
    requiredHint: "Rapor, {label} girildiğinde hazırlanır.",
    restricted: "Bu raporu görme yetkiniz yok. Yöneticinizden yetki isteyin.",
    moreFailed: "Raporun devamı yüklenemedi: {reason}",
    retry: "Yeniden dene",
    /** A reading that runs past `slowAfterMs` (10 s): its progress and its cancel button. */
    progress: "Rapor hazırlanıyor",
    progressCount: "{read} / {total} satır",
    cancel: "İptal",
  },
  /** The Raporlar pages (`ReportsPage`, `ReportScreen`). */
  screens: {
    /** The way back to the list. */
    back: "Raporlar",
  },
  schedule: {
    /** A meter rule (every 10 000 km) given to a scheduled export. */
    calendarOnly: "takvime bağlı bir kural seçin.",
  },
  print: {
    /** The report layout's name in the template store. */
    templateName: "Rapor",
    printedAt: "Yazdırılma: {at}",
    rows: "{count} satır",
    capped:
      "{total} satırın ilk {shown} satırı yazdırıldı. Tamamı için raporu Excel'e aktarın.",
  },
};

/** The package's texts. */
type ReportTexts = typeof REPORT_TEXTS;

/** A program's changes to the texts, at any depth. */
type ReportTextOverrides = TextOverrides<ReportTexts>;

export type { ReportTextOverrides, ReportTexts };
export { REPORT_TEXTS };
