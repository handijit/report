import type {
  ReportDefinition,
  ReportNote,
  ReportSource,
} from "../types/definition";

type Words = Readonly<Record<string, string>>;

// A replacer function, so a `$` in a word is never read as a replacement pattern.
const wordsIn = (text: string, words: Words): string =>
  Object.entries(words).reduce(
    (current, [mark, word]) => current.replaceAll(mark, () => word),
    text
  );

/** Every text at any depth with its marks replaced; functions and numbers as they are. */
const localized = (value: unknown, words: Words): unknown => {
  if (typeof value === "string") return wordsIn(value, words);
  if (Array.isArray(value)) return value.map((item) => localized(item, words));
  if (typeof value === "object" && value !== null)
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, localized(item, words)])
    );
  return value;
};

/** The SQL with the marks inside its string literals (`labelSql`) replaced, quotes doubled. */
const localizedSource = (source: ReportSource, words: Words): ReportSource => {
  const quoted = Object.fromEntries(
    Object.entries(words).map(([mark, word]) => [
      mark,
      word.replaceAll("'", "''"),
    ])
  );
  if (typeof source === "string") return wordsIn(source, quoted);
  return (values) => {
    const built = source(values);
    return { ...built, sql: wordsIn(built.sql, quoted) };
  };
};

/** The note with the marks of its sentence replaced. */
const localizedNote =
  (note: ReportNote, words: Words): ReportNote =>
  (values, read) => {
    const sentence = note(values, read);
    return sentence === null ? null : wordsIn(sentence, words);
  };

/**
 * A definition with the program's words in it: `words` maps each mark a definition writes
 * (`"{object}"`) to the word this program says ("Araç"), in its titles, labels, choices and note and in
 * the labels its SQL writes. In SQL a mark stands inside a string literal only. The parameters
 * the source binds stay as they are.
 */
const localizeReport = <T extends ReportDefinition>(
  definition: T,
  words: Words
): T => {
  const { source, note, ...rest } = definition;
  return {
    ...(localized(rest, words) as Omit<T, "source" | "note">),
    source: localizedSource(source, words),
    ...(note === undefined ? {} : { note: localizedNote(note, words) }),
  } as T;
};

export { localizeReport };
