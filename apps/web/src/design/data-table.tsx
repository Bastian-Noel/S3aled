/**
 * Table header behaviour shared by every list (journal, accounts…).
 *
 * - Click a column header: sort ascending, then descending, then back to the original order.
 * - Right-click the header: show or hide columns. The choice is kept in localStorage per table.
 * The rows keep their own markup; this hook only gives the visible columns, the grid template and the order.
 */
import { intlLocale, t } from "../i18n";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "../components/icon";
import { useContextActions } from "./context-menu";

export interface TableColumn<T> {
  key: string;
  label: string;
  /** CSS grid track, e.g. "minmax(140px, 1fr)". */
  width: string;
  /** Value used to sort; omit for a column that cannot be sorted. */
  sortValue?: (row: T) => string | number | null | undefined;
  /** False for a column that must stay visible. */
  hideable?: boolean;
  render(row: T): ReactNode;
}

type Sort = { key: string; direction: "asc" | "desc" } | null;

function readHidden(id: string): string[] {
  try {
    const raw = localStorage.getItem(`s3aled:table:${id}:hidden`);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}

export function useDataTable<T>(id: string, columns: TableColumn<T>[], rows: T[], options?: { trailing?: string }) {
  const [hidden, setHidden] = useState<string[]>(() => readHidden(id));
  const [sort, setSort] = useState<Sort>(null);

  const visible = columns.filter((column) => column.hideable === false || !hidden.includes(column.key));
  const gridTemplate = [...visible.map((column) => column.width), ...(options?.trailing ? [options.trailing] : [])].join(" ");

  const sorted = useMemo(() => {
    const column = sort && columns.find((candidate) => candidate.key === sort.key);
    if (!sort || !column?.sortValue) return rows;
    const factor = sort.direction === "asc" ? 1 : -1;
    const value = column.sortValue;
    return [...rows].sort((left, right) => {
      const a = value(left);
      const b = value(right);
      if (a == null && b == null) return 0;
      if (a == null) return 1;
      if (b == null) return -1;
      return (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), intlLocale(), { numeric: true, sensitivity: "base" })) * factor;
    });
  }, [rows, sort, columns]);

  const toggleColumn = (key: string) => {
    setHidden((current) => {
      const next = current.includes(key) ? current.filter((value) => value !== key) : [...current, key];
      // Never hide every column.
      if (columns.every((column) => column.hideable === false || next.includes(column.key))) return current;
      try { localStorage.setItem(`s3aled:table:${id}:hidden`, JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  };

  const cycleSort = (key: string) => {
    setSort((current) => (current?.key !== key ? { key, direction: "asc" } : current.direction === "asc" ? { key, direction: "desc" } : null));
  };

  return { visible, gridTemplate, rows: sorted, sort, cycleSort, hidden, toggleColumn, columns };
}

export function DataTableHeader<T>(props: { table: ReturnType<typeof useDataTable<T>>; trailing?: ReactNode; className?: string }) {
  const { table } = props;
  const ref = useRef<HTMLElement>(null);
  useContextActions(ref, () => ({
    title: t("Colonnes"),
    actions: table.columns
      .filter((column) => column.hideable !== false)
      .map((column) => ({
        id: `column-${column.key}`,
        label: column.label,
        checked: !table.hidden.includes(column.key),
        keepOpen: true,
        run: () => table.toggleColumn(column.key),
      })),
  }));
  return (
    <header
      className={`ds-table-head ${props.className ?? ""}`}
      data-cursor-label={t("Clic droit : colonnes")}
      ref={ref}
      style={{ gridTemplateColumns: table.gridTemplate }}
    >
      {table.visible.map((column) => {
        const active = table.sort?.key === column.key ? table.sort.direction : null;
        return column.sortValue ? (
          <button
            aria-sort={active === "asc" ? "ascending" : active === "desc" ? "descending" : "none"}
            className={active ? "is-sorted" : ""}
            data-cursor="action"
            key={column.key}
            onClick={() => table.cycleSort(column.key)}
            type="button"
          >
            {column.label}
            <i aria-hidden="true">{active ? <Icon name={active === "asc" ? "chevron-up" : "chevron-down"} /> : null}</i>
          </button>
        ) : (
          <span key={column.key}>{column.label}</span>
        );
      })}
      {props.trailing ?? null}
    </header>
  );
}
