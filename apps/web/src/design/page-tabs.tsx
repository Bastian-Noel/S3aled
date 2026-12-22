import { useEffect, useRef, useState } from "react";

export interface PageTab {
  id: string;
  label: string;
  badge?: number;
  /** One line under the tabs saying what this part is for. */
  description?: string | undefined;
}

/** Third navigation level: the parts of one settings page. Wraps on a phone instead of scrolling sideways. */
export function PageTabs(props: { label: string; tabs: PageTab[]; active: string; onChange(id: string): void }) {
  if (props.tabs.length < 2) return null;
  const hint = props.tabs.find((tab) => tab.id === props.active)?.description;
  return <div className="page-tabs-block">
  <div aria-label={props.label} className="page-tabs" role="tablist">
    {props.tabs.map((tab) => <button aria-selected={tab.id === props.active} key={tab.id} onClick={() => props.onChange(tab.id)} role="tab" type="button">
      {tab.label}{Boolean(tab.badge) && <i>{tab.badge}</i>}
    </button>)}
  </div>
  {hint && <p className="page-tabs-hint">{hint}</p>}
  </div>;
}

/**
 * `tabOfField` answers the setting search: which tab holds a field, so it is open before the page scrolls to it.
 * The open tab lives in the address (#credits/prix): it survives a save, a reload and can be linked.
 */
export function usePageTab(ids: string[], page: string, tabOfField?: (field: string) => string | undefined): [string, (id: string) => void] {
  const known = ids.join("|");
  const read = () => {
    const [section, tab] = window.location.hash.slice(1).split("/");
    return section === page && tab && ids.includes(tab) ? tab : ids[0] ?? "";
  };
  const [tab, setTab] = useState(read);
  useEffect(() => {
    const sync = () => setTab(read());
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [known, page]);
  const open = (id: string) => { setTab(id); history.replaceState(null, "", `#${page}/${id}`); };
  const find = useRef(tabOfField);
  find.current = tabOfField;
  useEffect(() => {
    const reveal = (event: Event) => {
      const wanted = find.current?.((event as CustomEvent<string>).detail);
      if (wanted) open(wanted);
    };
    window.addEventListener("s3aled:reveal-field", reveal);
    return () => window.removeEventListener("s3aled:reveal-field", reveal);
  }, [page]);
  return [ids.includes(tab) ? tab : ids[0] ?? "", open];
}
