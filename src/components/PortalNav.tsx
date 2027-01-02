import { useEffect, useRef, useState } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import "./portal-nav.css";

export interface PortalNavItem { id: string; label: string; icon: LucideIcon; count?: number }
export interface PortalNavGroup { title: string; items: PortalNavItem[] }

/**
 * The list of sections, one look for the administration and the partners.
 * A group folds under its title and the browser remembers it; a folded group
 * still shows how much is waiting inside. The page that is open is never hidden.
 */
export function PortalNav({ groups, current, label, storageKey, startFolded = [], iconsOnly = false, onSelect }: {
  groups: PortalNavGroup[];
  current: string;
  label: string;
  storageKey: string;
  /** Titles folded until the person opens them. */
  startFolded?: string[];
  iconsOnly?: boolean;
  onSelect: (id: string) => void;
}) {
  const [folded, setFolded] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
      if (Array.isArray(saved)) return saved;
    } catch { /* A private window keeps the usual order. */ }
    return startFolded;
  });
  const save = (next: string[]) => {
    setFolded(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Not remembered, still works. */ }
  };

  // Opening a page from the search or a notification opens its group too.
  const currentGroup = groups.find(group => group.items.some(item => item.id === current))?.title;
  useEffect(() => {
    if (currentGroup) setFolded(titles => titles.includes(currentGroup) ? titles.filter(title => title !== currentGroup) : titles);
  }, [current, currentGroup]);
  const openItem = useRef<HTMLButtonElement>(null);
  useEffect(() => { openItem.current?.scrollIntoView({ block: "nearest" }); }, [current, iconsOnly]);

  return (
    <nav className={`portal-nav ${iconsOnly ? "is-icons" : ""}`} aria-label={label}>
      {groups.map(group => {
        const open = iconsOnly || !folded.includes(group.title);
        const waiting = group.items.reduce((sum, item) => sum + (item.count || 0), 0);
        return (
          <section key={group.title} className="portal-nav-group">
            {!iconsOnly && (
              <button type="button" className="portal-nav-title" aria-expanded={open}
                onClick={() => save(open ? [...folded, group.title] : folded.filter(title => title !== group.title))}>
                <span>{group.title}</span>
                {!open && waiting > 0 && <b className="portal-nav-count">{waiting}</b>}
                <ChevronDown size={16} aria-hidden="true" />
              </button>
            )}
            {open && (
              <ul>
                {group.items.map(({ id, label: name, icon: Icon, count }) => (
                  <li key={id}>
                    <button type="button" ref={id === current ? openItem : undefined} className="portal-nav-item" aria-current={id === current ? "page" : undefined}
                      aria-label={count ? `${name}، ${count} في الانتظار` : name} title={iconsOnly ? name : undefined}
                      onClick={() => onSelect(id)}>
                      <Icon size={20} strokeWidth={id === current ? 2.25 : 1.9} aria-hidden="true" />
                      <span>{name}</span>
                      {Boolean(count) && <b className="portal-nav-count">{count}</b>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </nav>
  );
}
