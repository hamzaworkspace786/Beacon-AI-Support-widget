import Link from "next/link";

export type BotTab =
  | "settings"
  | "knowledge"
  | "playground"
  | "install"
  | "orders"
  | "conversations"
  | "leads";

// The section tabs on a bot's page.
export function BotTabs({ botId, active }: { botId: string; active: BotTab }) {
  const tabs: { key: BotTab; label: string; href: string }[] = [
    { key: "settings", label: "Settings", href: `/dashboard/bots/${botId}` },
    { key: "knowledge", label: "Knowledge", href: `/dashboard/bots/${botId}/knowledge` },
    { key: "playground", label: "Playground", href: `/dashboard/bots/${botId}/playground` },
    { key: "install", label: "Install", href: `/dashboard/bots/${botId}/install` },
    { key: "orders", label: "Orders", href: `/dashboard/bots/${botId}/orders` },
    { key: "conversations", label: "Conversations", href: `/dashboard/bots/${botId}/conversations` },
    { key: "leads", label: "Leads", href: `/dashboard/bots/${botId}/leads` },
  ];

  return (
    <nav
      aria-label="Bot sections"
      className="mt-6 flex gap-1 overflow-x-auto border-b border-line"
    >
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={active === tab.key ? "page" : undefined}
          className={`-mb-px whitespace-nowrap border-b-2 px-3 pb-3 text-sm transition-colors ${
            active === tab.key
              ? "border-brand font-semibold text-ink"
              : "border-transparent font-medium text-muted hover:text-ink"
          }`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
