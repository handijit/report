import { isGranted, quickRangeDates, quickRangesOf } from "@handijitcom/report";
import type {
  ChoiceFilter,
  DateRangeFilter,
  FilterValue,
  FilterValues,
  NumberFilter,
  QuickRange,
  ReportChoice,
  ReportFilter,
  SourcelessReport,
} from "@handijitcom/report";
import {
  Button,
  DateField,
  DateRange,
  Field,
  IconButton,
  Input,
  Select,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FieldChildProps } from "@handijitcom/ui";
import { useEffect, useEffectEvent, useState } from "react";
import type { KeyboardEvent, ReactElement, ReactNode } from "react";
import { Search, XLg } from "react-bootstrap-icons";

import { useReportTexts } from "./texts";

/** Props of `ReportFilterBar`. */
type ReportFilterBarProps = {
  /** The report. */
  definition: SourcelessReport;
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

/** A filter under its visible label (ui's `Field`): the label names the control it wraps. */
const Labelled = ({
  label,
  isRequired = false,
  isWide = false,
  isPeriod = false,
  children,
}: {
  label: string;
  isRequired?: boolean;
  /** Takes the room left (a search). */
  isWide?: boolean;
  /** As wide as its choice and its two days on one line. */
  isPeriod?: boolean;
  children: (control: FieldChildProps) => ReactNode;
}): ReactElement => (
  <Field
    label={label}
    isRequired={isRequired}
    className={
      isPeriod
        ? "hd-report-filters__field hd-report-filters__period"
        : isWide
          ? "hd-report-filters__field hd-report-filters__wide"
          : "hd-report-filters__field"
    }
  >
    {children}
  </Field>
);

/** A search box: applies a moment after typing stops, Escape empties it. */
const SearchField = ({
  control,
  value,
  onCommit,
}: {
  control: FieldChildProps;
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
      {...control}
      prefix={<Search aria-hidden />}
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
  control,
  value,
  type = "text",
  min,
  max,
  onCommit,
}: {
  control: FieldChildProps;
  value: string;
  type?: "text" | "number";
  min?: number;
  max?: number;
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
      type={type}
      min={min}
      max={max}
      {...control}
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
  const ranges = quickRangesOf(filter);
  return (
    ranges.find((range) => {
      if (range === "custom" || range === "all") return false;
      const dates = quickRangeDates(range, today);
      return dates.from === value.from && dates.to === value.to;
    }) ?? "custom"
  );
};

/**
 * A period on one line, as app-kit's `PeriodPicker`: the quick periods, and the boxes of its two
 * days only while they are the user's own.
 */
const PeriodField = ({
  control,
  filter,
  value,
  today,
  onCommit,
}: {
  control: FieldChildProps;
  filter: DateRangeFilter;
  value: FilterValue | undefined;
  today: string;
  onCommit: (value: FilterValue) => void;
}): ReactElement => {
  const texts = useReportTexts();
  // "Seçilen tarihler" stays chosen while the days in the boxes happen to have a name.
  const [isOwn, setOwn] = useState(false);
  const period = typeof value === "object" && value !== null ? value : null;
  const ranges = quickRangesOf(filter);
  const chosen = isOwn ? "custom" : rangeOf(filter, value, today);
  const showAll = (): void => {
    setOwn(false);
    onCommit(null);
  };
  return (
    <div className="hd-report-filters__range">
      <Select<QuickRange>
        id={control.id}
        size="sm"
        placeholder={texts.view.choose}
        label={filter.label}
        value={chosen}
        options={ranges.map((range) => ({
          value: range,
          label: texts.quickRanges[range],
        }))}
        onChange={(range) => {
          setOwn(range === "custom");
          if (range === "custom") return;
          const dates = quickRangeDates(range, today);
          onCommit(dates.from === null ? null : dates);
        }}
      />
      {chosen === "custom" && (
        <DateRange
          size="sm"
          startLabel={`${filter.label}: ${texts.view.from}`}
          endLabel={`${filter.label}: ${texts.view.to}`}
          value={{ start: period?.from ?? "", end: period?.to ?? "" }}
          onChange={({ start, end }) => {
            onCommit(
              start === "" && end === ""
                ? null
                : {
                    from: start === "" ? null : start,
                    to: end === "" ? null : end,
                  }
            );
          }}
        />
      )}
      {period !== null &&
        filter.required !== true &&
        ranges.includes("all") &&
        // Beside the boxes the line has room for its sign alone.
        (chosen === "custom" ? (
          <IconButton
            type="button"
            size="sm"
            label={texts.view.showAll}
            icon={<XLg aria-hidden />}
            onClick={showAll}
          />
        ) : (
          <Button
            type="button"
            size={UISize.SMALL}
            variant={UIVariant.GHOST}
            onClick={showAll}
          >
            {texts.view.showAll}
          </Button>
        ))}
    </div>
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
      <Labelled
        key={filter.key}
        label={filter.label}
        isRequired={filter.required === true}
      >
        {(control) => (
          <Select<string>
            id={control.id}
            size="sm"
            placeholder={texts.view.choose}
            label={filter.label}
            required={filter.required === true}
            value={
              index === -1
                ? filter.required === true
                  ? null
                  : ALL
                : String(index)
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
        )}
      </Labelled>
    );
  };

  const rangeField = (filter: DateRangeFilter): ReactElement => (
    <Labelled key={filter.key} label={filter.label} isPeriod>
      {(control) => (
        <PeriodField
          control={control}
          filter={filter}
          value={values[filter.key]}
          today={today}
          onCommit={(value) => {
            set(filter.key, value);
          }}
        />
      )}
    </Labelled>
  );

  const numberField = (filter: NumberFilter): ReactElement => {
    const value = values[filter.key];
    return (
      <Labelled
        key={filter.key}
        label={filter.label}
        isRequired={filter.required === true}
      >
        {(control) => (
          <CommitField
            control={control}
            type="number"
            min={filter.min}
            max={filter.max}
            value={typeof value === "number" ? String(value) : ""}
            onCommit={(text) => {
              const number = Number(text);
              set(
                filter.key,
                text === "" || !Number.isSafeInteger(number) ? null : number
              );
            }}
          />
        )}
      </Labelled>
    );
  };

  /** A yes-or-no list: every value, yes or no. */
  const yesNoField = (filter: ReportFilter): ReactElement => {
    const value = values[filter.key];
    return (
      <Labelled key={filter.key} label={filter.label}>
        {(control) => (
          <Select<string>
            id={control.id}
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
        )}
      </Labelled>
    );
  };

  const field = (filter: ReportFilter): ReactElement => {
    const value = values[filter.key];
    switch (filter.type) {
      case "search":
        return (
          <Labelled key={filter.key} label={filter.label} isWide>
            {(control) => (
              <SearchField
                control={control}
                value={typeof value === "string" ? value : ""}
                onCommit={(text) => {
                  set(filter.key, text === "" ? null : text);
                }}
              />
            )}
          </Labelled>
        );
      case "text":
        return (
          <Labelled
            key={filter.key}
            label={filter.label}
            isRequired={filter.required === true}
          >
            {(control) => (
              <CommitField
                control={control}
                value={typeof value === "string" ? value : ""}
                onCommit={(text) => {
                  set(filter.key, text === "" ? null : text);
                }}
              />
            )}
          </Labelled>
        );
      case "choice":
        return choiceField(filter);
      case "dateRange":
        return rangeField(filter);
      case "date":
        return (
          <Labelled key={filter.key} label={filter.label}>
            {(control) => (
              <DateField
                {...control}
                size="sm"
                value={typeof value === "string" ? value : ""}
                onChange={(event) => {
                  set(
                    filter.key,
                    event.target.value === "" ? null : event.target.value
                  );
                }}
              />
            )}
          </Labelled>
        );
      case "number":
        return numberField(filter);
      default:
        return yesNoField(filter);
    }
  };

  const groupings = definition.groupings ?? [];
  return (
    <div className="hd-report-filters" data-tour="report-filters">
      {(definition.filters ?? [])
        .filter((filter) => isGranted(filter.restricted, granted))
        .map(field)}
      {onGroupingChange !== undefined && groupings.length > 0 && (
        <Labelled label={texts.view.grouping}>
          {(control) => (
            <Select<string>
              id={control.id}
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
        </Labelled>
      )}
    </div>
  );
};

export type { ReportFilterBarProps };
export { ReportFilterBar };
