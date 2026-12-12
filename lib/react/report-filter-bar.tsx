import {
  DEFAULT_QUICK_RANGES,
  isGranted,
  quickRangeDates,
} from "@handijitcom/report";
import type {
  ChoiceFilter,
  DateRangeFilter,
  FilterValue,
  FilterValues,
  NumberFilter,
  QuickRange,
  ReportChoice,
  ReportDefinition,
  ReportFilter,
} from "@handijitcom/report";
import { DateField, DateRange, Input, Select } from "@handijitcom/ui";
import { useEffect, useEffectEvent, useState } from "react";
import type { KeyboardEvent, ReactElement } from "react";
import { Search } from "react-bootstrap-icons";

import { useReportTexts } from "./texts";

/** Props of `ReportFilterBar`. */
type ReportFilterBarProps = {
  /** The report. */
  definition: ReportDefinition;
  /** The filters' values. */
  values: FilterValues;
  /** Called with every filter's next values. */
  onChange: (values: FilterValues) => void;
  /** The company's day, which the quick periods end on. */
  today: string;
  /** The permissions of the user (default none): other restricted filters are not offered. */
  granted?: readonly string[];
  /** The choices of filters whose options the host loads, by filter key. */
  options?: Readonly<Record<string, readonly ReportChoice[]>>;
  /** The grouping's key, or null. */
  grouping?: string | null;
  /** Called with the next grouping; without it no grouping is offered. */
  onGroupingChange?: (grouping: string | null) => void;
};

/** The "every value" choice of a list that is not required. */
const ALL = "__all";
/** How long the search waits after the last key before it applies. */
const SEARCH_DELAY = 250;

/** A search box: applies a moment after typing stops, Escape empties it. */
const SearchField = ({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
}): ReactElement => {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value !== draft.trim()) setDraft(value);
  }
  const commit = useEffectEvent((text: string) => {
    if (text.trim() !== value) onCommit(text.trim());
  });
  useEffect(() => {
    const timer = setTimeout(() => {
      commit(draft);
    }, SEARCH_DELAY);
    return () => {
      clearTimeout(timer);
    };
  }, [draft]);
  return (
    <Input
      size="sm"
      className="hd-report-filters__search"
      prefix={<Search aria-hidden />}
      placeholder={label}
      aria-label={label}
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && draft !== "") {
          event.preventDefault();
          setDraft("");
        }
      }}
    />
  );
};

/** A text box that applies on Enter or when it loses the focus (a lot number, a code). */
const CommitField = ({
  label,
  value,
  type = "text",
  min,
  max,
  isRequired,
  onCommit,
}: {
  label: string;
  value: string;
  type?: "text" | "number";
  min?: number;
  max?: number;
  isRequired: boolean;
  onCommit: (value: string) => void;
}): ReactElement => {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setDraft(value);
  }
  const apply = (): void => {
    if (draft.trim() !== value) onCommit(draft.trim());
  };
  return (
    <Input
      size="sm"
      className="hd-report-filters__text"
      type={type}
      min={min}
      max={max}
      placeholder={label}
      aria-label={label}
      aria-required={isRequired}
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={apply}
      onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === "Enter") apply();
      }}
    />
  );
};

/** The quick period whose days the value is, `all` without a value, or `custom`. */
const rangeOf = (
  filter: DateRangeFilter,
  value: FilterValue | undefined,
  today: string
): QuickRange => {
  if (value === null || value === undefined || typeof value !== "object")
    return "all";
  const ranges = filter.quickRanges ?? DEFAULT_QUICK_RANGES;
  return (
    ranges.find((range) => {
      if (range === "custom" || range === "all") return false;
      const dates = quickRangeDates(range, today);
      return dates.from === value.from && dates.to === value.to;
    }) ?? "custom"
  );
};

/**
 * The filter bar of a report: each filter the user may use, in the definition's order (search
 * and text boxes, lists, periods with their quick choices, days, numbers, yes or no), then the
 * grouping. A search applies a moment after typing stops; a text or a number on Enter.
 */
const ReportFilterBar = ({
  definition,
  values,
  onChange,
  today,
  granted = [],
  options = {},
  grouping = null,
  onGroupingChange,
}: ReportFilterBarProps): ReactElement => {
  const texts = useReportTexts();
  const set = (key: string, value: FilterValue): void => {
    onChange({ ...values, [key]: value });
  };

  const choiceField = (filter: ChoiceFilter): ReactElement => {
    const choices = filter.options ?? options[filter.key] ?? [];
    const index = choices.findIndex(
      (choice) => choice.value === values[filter.key]
    );
    return (
      <Select<string>
        key={filter.key}
        size="sm"
        placeholder={texts.view.choose}
        label={filter.label}
        required={filter.required === true}
        value={
          index === -1 ? (filter.required === true ? null : ALL) : String(index)
        }
        options={[
          ...(filter.required === true
            ? []
            : [{ value: ALL, label: texts.view.all }]),
          ...choices.map((choice, at) => ({
            value: String(at),
            label: choice.label,
          })),
        ]}
        onChange={(picked) => {
          set(
            filter.key,
            picked === ALL
              ? null
              : (choices[Number(picked)] as ReportChoice).value
          );
        }}
      />
    );
  };

  const rangeField = (filter: DateRangeFilter): ReactElement => {
    const value = values[filter.key];
    const period = typeof value === "object" && value !== null ? value : null;
    const ranges = filter.quickRanges ?? DEFAULT_QUICK_RANGES;
    return (
      <div key={filter.key} className="hd-report-filters__range">
        <Select<QuickRange>
          size="sm"
          placeholder={texts.view.choose}
          label={filter.label}
          value={rangeOf(filter, value, today)}
          options={ranges.map((range) => ({
            value: range,
            label: texts.quickRanges[range],
          }))}
          onChange={(range) => {
            if (range === "custom") return;
            const dates = quickRangeDates(range, today);
            set(filter.key, dates.from === null ? null : dates);
          }}
        />
        <DateRange
          size="sm"
          startLabel={`${filter.label}: ${texts.view.from}`}
          endLabel={`${filter.label}: ${texts.view.to}`}
          value={{ start: period?.from ?? "", end: period?.to ?? "" }}
          onChange={({ start, end }) => {
            set(
              filter.key,
              start === "" && end === ""
                ? null
                : {
                    from: start === "" ? null : start,
                    to: end === "" ? null : end,
                  }
            );
          }}
        />
      </div>
    );
  };

  const numberField = (filter: NumberFilter): ReactElement => {
    const value = values[filter.key];
    return (
      <CommitField
        key={filter.key}
        label={filter.label}
        type="number"
        min={filter.min}
        max={filter.max}
        isRequired={filter.required === true}
        value={typeof value === "number" ? String(value) : ""}
        onCommit={(text) => {
          const number = Number(text);
          set(
            filter.key,
            text === "" || !Number.isSafeInteger(number) ? null : number
          );
        }}
      />
    );
  };

  const field = (filter: ReportFilter): ReactElement => {
    const value = values[filter.key];
    switch (filter.type) {
      case "search":
        return (
          <SearchField
            key={filter.key}
            label={filter.label}
            value={typeof value === "string" ? value : ""}
            onCommit={(text) => {
              set(filter.key, text === "" ? null : text);
            }}
          />
        );
      case "text":
        return (
          <CommitField
            key={filter.key}
            label={filter.label}
            isRequired={filter.required === true}
            value={typeof value === "string" ? value : ""}
            onCommit={(text) => {
              set(filter.key, text === "" ? null : text);
            }}
          />
        );
      case "choice":
        return choiceField(filter);
      case "dateRange":
        return rangeField(filter);
      case "date":
        return (
          <DateField
            key={filter.key}
            size="sm"
            aria-label={filter.label}
            title={filter.label}
            value={typeof value === "string" ? value : ""}
            onChange={(event) => {
              set(
                filter.key,
                event.target.value === "" ? null : event.target.value
              );
            }}
          />
        );
      case "number":
        return numberField(filter);
      default:
        return (
          <Select<string>
            key={filter.key}
            size="sm"
            placeholder={texts.view.choose}
            label={filter.label}
            value={value === true ? "yes" : value === false ? "no" : ALL}
            options={[
              { value: ALL, label: texts.view.all },
              { value: "yes", label: texts.values.yes },
              { value: "no", label: texts.values.no },
            ]}
            onChange={(picked) => {
              set(filter.key, picked === ALL ? null : picked === "yes");
            }}
          />
        );
    }
  };

  const groupings = definition.groupings ?? [];
  return (
    <div className="hd-report-filters" data-tour="report-filters">
      {(definition.filters ?? [])
        .filter((filter) => isGranted(filter.restricted, granted))
        .map(field)}
      {onGroupingChange !== undefined && groupings.length > 0 && (
        <Select<string>
          size="sm"
          placeholder={texts.view.choose}
          label={texts.view.grouping}
          value={grouping ?? ALL}
          options={[
            { value: ALL, label: texts.view.ungrouped },
            ...groupings.map((item) => ({
              value: item.key,
              label: item.label,
            })),
          ]}
          onChange={(picked) => {
            onGroupingChange(picked === ALL ? null : picked);
          }}
        />
      )}
    </div>
  );
};

export type { ReportFilterBarProps };
export { ReportFilterBar };
