import { createFormat, mergeTexts } from "@handijitcom/app-kit";
import {
  checkTemplateDefinition,
  DOC_TEMPLATE_TEXTS,
  TemplateError,
} from "@handijitcom/doc-template";
import { describe, expect, test } from "vitest";

import { REPORT_TEXTS } from "../../lib/index";
import {
  renderReportDocument,
  REPORT_TEMPLATE_KEY,
  reportPrintData,
  reportTemplate,
  toReportDocument,
} from "../../lib/print";
import { DEMO, demoDatabase } from "../support/demo";
import { readReport } from "../../lib/sqlite";

const COMPANY = {
  name: "Han Ticaret A.Ş.",
  address: "Kızılay / Ankara",
  phone: "0312 000 00 00",
};
const AT = "2026-11-14T11:05:00.000Z";

describe("toReportDocument", () => {
  const reading = readReport(demoDatabase(), DEMO, {}, { granted: ["cost"] });
  const rows = [...reading.pages()].flat();

  test("the file's columns the user may see, each cell as the screen writes it, the totals row", () => {
    const document = toReportDocument(
      DEMO,
      {
        rows,
        total: reading.total,
        totals: reading.totals,
        filters: { values: { warehouse: "a" }, grouping: null },
        company: COMPANY,
        printedAt: AT,
      },
      { granted: ["cost"] }
    );
    expect(document).toMatchObject({
      title: "Stok durumu",
      company: COMPANY,
      subtitle: "Depo: Ankara",
      printedAt: "Yazdırılma: 14.11.2026 14:05",
      remark: "7 satır",
    });
    expect(document.columns).toEqual([
      { key: "code", label: "Kod", align: "start", isCode: true },
      { key: "name", label: "Ürün", align: "start", isCode: false },
      { key: "warehouse", label: "Depo", align: "start", isCode: false },
      { key: "qty", label: "Miktar", align: "end", isCode: false },
      { key: "value", label: "Değer", align: "end", isCode: false },
      {
        key: "expires_on",
        label: "Son kullanma",
        align: "start",
        isCode: false,
      },
    ]);
    expect(document.rows[0]).toEqual([
      "CAY-1",
      "Çay",
      "Ankara",
      "3 kg",
      "1.200,00 TL",
      "01.03.2027",
    ]);
    expect(document.rows.at(-1)?.at(-1)).toBe("–");
    expect(document.foot).toEqual([
      "Toplam",
      "",
      "",
      "45 adet\n23 kg",
      "5.983,10 TL\n12,00 USD",
      "",
    ]);
  });

  test("fewer rows than the filter matches says so; no totals, no company, no filters", () => {
    const document = toReportDocument(DEMO, {
      rows: rows.slice(0, 2),
      total: 1500,
    });
    expect(document).toMatchObject({
      company: null,
      subtitle: "",
      foot: null,
      remark:
        "1.500 satırın ilk 2 satırı yazdırıldı. Tamamı için raporu Excel'e aktarın.",
    });
    expect(document.columns.map((column) => column.key)).not.toContain("value");
    expect(document.printedAt).toMatch(
      /^Yazdırılma: \d\d\.\d\d\.\d{4} \d\d:\d\d$/
    );
    // The first column's own total stands in place of the word.
    const first = toReportDocument(
      DEMO,
      {
        rows,
        totals: {
          qty: { value: 10_000, mixed: false, unit: "kg", decimals: 0 },
        },
      },
      {
        selected: ["qty"],
        format: createFormat({ timeZone: "UTC" }),
        empty: "",
      }
    );
    expect(first.foot).toEqual(["1 kg"]);
    expect(first.rows[0]).toEqual(["3 kg"]);
  });
});

describe("the printed report", () => {
  const document = toReportDocument(DEMO, {
    rows: [
      {
        key: "1",
        values: {
          code: "<b>K</b>",
          name: "Çay & {{x}}",
          warehouse: null,
          qty: 30_000,
          unit: "kg",
          decimals: 2,
          expires_on: "2027-03-01",
        },
      },
    ],
    totals: { qty: { value: 30_000, mixed: false, unit: "kg", decimals: 2 } },
    filters: { values: { query: "çay" } },
    company: COMPANY,
    printedAt: AT,
  });

  test("writes the report's note under the table, and no empty line without one", () => {
    const html = (note?: string): string =>
      renderReportDocument(toReportDocument(DEMO, { rows: [], note }), {
        stylesheet: "",
      }).html;
    expect(html("2 kayıt toplama girmedi.")).toMatch(
      /<\/table>\s*<p>2 kayıt toplama girmedi\.<\/p>\s*<div class="hd-summary">/
    );
    expect(html()).toMatch(/<\/table>\s*<div class="hd-summary">/);
  });

  test("is a doc-template template on the theme's classes, A4 landscape", () => {
    const template = reportTemplate();
    expect(template).toMatchObject({
      key: REPORT_TEMPLATE_KEY,
      name: "Rapor",
      kind: "report",
      paper: "A4-landscape",
    });
    expect(
      reportTemplate(
        mergeTexts(REPORT_TEXTS, { print: { templateName: "Döküm" } })
      ).name
    ).toBe("Döküm");
    // doc-template's store takes it as it takes any template.
    expect(checkTemplateDefinition(DOC_TEMPLATE_TEXTS, template).key).toBe(
      "report.table"
    );
    expect(template.source).not.toMatch(/<style|style=|#[0-9a-f]{3,6}\b/i);
  });

  test("renders the letterhead, the escaped table, the totals once and the footer", () => {
    const page = renderReportDocument(document, { stylesheet: "/* theme */" });
    expect(page).toMatchObject({ widthMm: 297, heightMm: 210, missing: [] });
    const { html } = page;
    expect(html).toContain('class="hd-letterhead"');
    expect(html).toContain("Han Ticaret A.Ş.");
    expect(html).toContain("Stok durumu");
    expect(html).toContain("Ara: çay");
    expect(html).toContain('<span class="hd-mono">&lt;b&gt;K&lt;/b&gt;</span>');
    expect(html).toContain("Çay &amp; {{x}}");
    expect(html).toContain('<td class="num">3 kg</td>');
    expect(html).toContain('<th class="num">Miktar</th>');
    expect(html).toContain("<strong>Toplam</strong>");
    expect(html.match(/<strong>3 kg<\/strong>/g)).toHaveLength(1);
    expect(html).toContain("1 satır");
    expect(html).toContain('class="hd-footer"');
    expect(html).toContain("/* theme */");
    expect(html).not.toContain("Han Dijit");
  });

  test("without a company: the title alone; options pass to the layout", () => {
    const bare = { ...document, company: null, subtitle: "", foot: null };
    const page = renderReportDocument(bare, {
      stylesheet: "",
      paper: "A4",
      margin: 12,
      pageNumbers: true,
      lang: "en",
    });
    expect(page).toMatchObject({ widthMm: 210, heightMm: 297 });
    expect(page.html).toContain(
      '<div class="hd-letterhead__title">Stok durumu</div>'
    );
    expect(page.html).not.toContain("hd-letterhead__subtitle");
    expect(page.html).not.toContain("hd-footer");
    expect(page.html).not.toContain("<strong>");
    expect(page.html).toContain('lang="en"');
    expect(
      renderReportDocument(
        { ...bare, subtitle: "Depo: Ankara" },
        { stylesheet: "" }
      ).html
    ).toContain('<div class="hd-letterhead__subtitle">Depo: Ankara</div>');
    // A copy the user changed in the store prints instead; a broken one says where.
    expect(
      renderReportDocument(bare, {
        stylesheet: "",
        source: "<p>{{document.title}}</p>",
      }).html
    ).toContain("<p>Stok durumu</p>");
    expect(() =>
      renderReportDocument(bare, { stylesheet: "", source: "{{#if}}" })
    ).toThrow(TemplateError);
  });

  test("prints a line per currency under a column that mixes them", () => {
    const { html } = renderReportDocument(
      { ...document, foot: ["Toplam", "", "", "", "10,00 TL\n5,00 USD"] },
      { stylesheet: "" }
    );
    expect(html).toContain(
      "<div><strong>10,00 TL</strong></div><div><strong>5,00 USD</strong></div>"
    );
  });

  test("its data: cells with their alignment and face", () => {
    const data = reportPrintData(document);
    expect(data.columns[3]).toEqual({ label: "Miktar", end: true });
    expect(data.rows[0]?.cells[0]).toEqual({
      text: "<b>K</b>",
      end: false,
      code: true,
    });
    expect(data.foot?.cells[3]).toEqual({
      text: "3 kg",
      lines: ["3 kg"],
      end: true,
      code: false,
    });
    expect(reportPrintData({ ...document, foot: null }).foot).toBeNull();
  });
});
