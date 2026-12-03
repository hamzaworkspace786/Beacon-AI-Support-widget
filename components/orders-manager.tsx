"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, PackageSearch, Trash2, Upload } from "lucide-react";
import { MAX_ORDERS_CSV_CHARS, MAX_ORDERS_PER_BOT } from "@/lib/constants";
import { ORDER_STATUSES, SAMPLE_ORDERS_CSV, STATUS_LABEL } from "@/lib/orders/rules";
import type { OrderSummary } from "@/lib/types";

// The owner's side of order lookup: the on/off switch, importing a CSV file of orders,
// and the list of what the bot can look up. The bot only ever answers from these rows.
export function OrdersManager({
  botId,
  initialEnabled,
  initialOrders,
  initialTotal,
}: {
  botId: string;
  initialEnabled: boolean;
  initialOrders: OrderSummary[];
  initialTotal: number;
}) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);

  const [enabled, setEnabled] = useState(initialEnabled);
  const [savingToggle, setSavingToggle] = useState(false);
  const [toggleError, setToggleError] = useState("");

  const [orders, setOrders] = useState(initialOrders);
  const [total, setTotal] = useState(initialTotal);
  const [csv, setCsv] = useState("");
  const [importing, setImporting] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [removing, setRemoving] = useState(false);

  async function toggle(next: boolean) {
    if (savingToggle) return;
    setToggleError("");
    setSavingToggle(true);
    const previous = enabled;
    setEnabled(next); // show the change at once, and put it back if saving fails
    try {
      const response = await fetch(`/api/bots/${botId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderLookup: next }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setEnabled(previous);
        setToggleError(data?.error ?? "The setting could not be saved. Try again.");
        return;
      }
      router.refresh();
    } catch {
      setEnabled(previous);
      setToggleError("The setting could not be saved. Check your connection and try again.");
    } finally {
      setSavingToggle(false);
    }
  }

  async function reload() {
    const response = await fetch(`/api/bots/${botId}/orders`, { cache: "no-store" });
    if (!response.ok) return;
    const data = (await response.json()) as { orders: OrderSummary[]; total: number };
    setOrders(data.orders);
    setTotal(data.total);
  }

  async function chooseFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // so choosing the same file again still triggers this
    if (!file) return;
    setProblems([]);
    setMessage("");
    if (file.size > MAX_ORDERS_CSV_CHARS * 2) {
      setProblems(["That file is too large. Keep it under about 150 KB."]);
      return;
    }
    setCsv(await file.text());
  }

  async function importOrders() {
    if (importing || !csv.trim()) return;
    if (
      total > 0 &&
      !window.confirm(`This replaces your ${total} current orders with the ones in this file. Continue?`)
    ) {
      return;
    }
    setProblems([]);
    setMessage("");
    setImporting(true);
    try {
      const response = await fetch(`/api/bots/${botId}/orders`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv }),
      });
      const data = (await response.json().catch(() => null)) as {
        imported?: number;
        error?: string;
        problems?: string[];
      } | null;
      if (!response.ok) {
        setProblems(data?.problems?.length ? data.problems : [data?.error ?? "The import failed. Try again."]);
        return;
      }
      setMessage(`Imported ${data?.imported ?? 0} orders.`);
      setCsv("");
      await reload();
    } catch {
      setProblems(["The import failed. Check your connection and try again."]);
    } finally {
      setImporting(false);
    }
  }

  async function removeAll() {
    if (removing || total === 0) return;
    if (!window.confirm(`Delete all ${total} orders? This can't be undone.`)) return;
    setProblems([]);
    setMessage("");
    setRemoving(true);
    try {
      const response = await fetch(`/api/bots/${botId}/orders`, { method: "DELETE" });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setProblems([data?.error ?? "The orders could not be deleted. Try again."]);
        return;
      }
      setOrders([]);
      setTotal(0);
    } catch {
      setProblems(["The orders could not be deleted. Check your connection and try again."]);
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm sm:p-6">
        <div className="flex items-start gap-3">
          <input
            id="order-lookup"
            type="checkbox"
            checked={enabled}
            disabled={savingToggle}
            onChange={(event) => void toggle(event.target.checked)}
            className="mt-1 h-5 w-5 shrink-0 cursor-pointer accent-brand disabled:opacity-60"
          />
          <div>
            <label htmlFor="order-lookup" className="cursor-pointer font-display text-lg font-semibold">
              Let the bot check order status
            </label>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              When a visitor asks about their order and gives an order number and the email they
              ordered with, the bot looks it up in the orders below and tells them the status. It
              asks for whatever is missing. Both must match the same order, and a wrong guess gets
              a plain &ldquo;no match&rdquo; that doesn&rsquo;t say which part was wrong.
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              The bot only ever sees the status, items, carrier, tracking number and expected date
              of the one matching order. Never the email list, addresses, phone numbers or
              payments. An order number plus an email is a light check, the same one most shops use
              on a &ldquo;track my order&rdquo; page, so keep sensitive details out of this file.
            </p>
          </div>
        </div>
        <p role="alert" aria-live="polite" className="mt-2 min-h-5 text-sm text-danger">
          {toggleError}
        </p>
        {enabled && total === 0 && (
          <p className="mt-1 rounded-lg bg-sunken px-3 py-2 text-sm text-muted">
            This is on, but there are no orders yet, so the bot can&rsquo;t look anything up.
            Import a file below.
          </p>
        )}
      </section>

      <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm sm:p-6">
        <h2 className="font-display text-lg font-semibold">Import orders</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          A CSV file with one order per row, up to {MAX_ORDERS_PER_BOT}. Importing replaces the
          orders you have now. The first row names the columns:{" "}
          <code className="rounded bg-sunken px-1 font-mono text-xs">order_number</code>,{" "}
          <code className="rounded bg-sunken px-1 font-mono text-xs">email</code> and{" "}
          <code className="rounded bg-sunken px-1 font-mono text-xs">status</code> are needed;{" "}
          <code className="rounded bg-sunken px-1 font-mono text-xs">items</code>,{" "}
          <code className="rounded bg-sunken px-1 font-mono text-xs">carrier</code>,{" "}
          <code className="rounded bg-sunken px-1 font-mono text-xs">tracking_number</code> and{" "}
          <code className="rounded bg-sunken px-1 font-mono text-xs">estimated_delivery</code>{" "}
          (like 2026-12-24) are optional. Status is one of:{" "}
          {ORDER_STATUSES.map((status) => STATUS_LABEL[status].toLowerCase()).join(", ")}.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input
            ref={fileInput}
            type="file"
            accept=".csv,text/csv"
            onChange={(event) => void chooseFile(event)}
            className="sr-only"
            id="orders-file"
          />
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-3.5 py-2 text-sm font-medium shadow-sm transition-colors hover:bg-sunken"
          >
            <Upload size={15} aria-hidden="true" />
            Choose a CSV file
          </button>
          <button
            type="button"
            onClick={() => {
              setCsv(SAMPLE_ORDERS_CSV);
              setProblems([]);
              setMessage("");
            }}
            className="text-sm font-semibold text-brand underline-offset-4 hover:underline"
          >
            Load sample orders
          </button>
        </div>

        <label htmlFor="orders-csv" className="sr-only">
          Orders as CSV text
        </label>
        <textarea
          id="orders-csv"
          rows={6}
          value={csv}
          onChange={(event) => setCsv(event.target.value)}
          placeholder="Or paste CSV text here"
          spellCheck={false}
          className="mt-3 w-full resize-y rounded-lg border border-line bg-surface px-3 py-2.5 font-mono text-xs text-ink placeholder:text-muted/60 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
        />

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void importOrders()}
            disabled={importing || !csv.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-on-brand shadow-sm transition-colors hover:bg-brand-strong disabled:opacity-60"
          >
            {importing && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
            Import orders
          </button>
          <p role="status" aria-live="polite" className="text-sm text-ok">
            {message}
          </p>
        </div>

        {problems.length > 0 && (
          <div role="alert" className="mt-3 rounded-lg bg-danger-soft px-3 py-2.5 text-sm text-danger">
            <ul className="list-inside list-disc space-y-0.5">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold">Orders the bot can look up ({total})</h2>
            {total > orders.length && (
              <p className="mt-1 text-sm text-muted">Showing the first {orders.length}.</p>
            )}
          </div>
          {total > 0 && (
            <button
              type="button"
              onClick={() => void removeAll()}
              disabled={removing}
              className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-3.5 py-2 text-sm font-medium text-danger shadow-sm transition-colors hover:bg-danger-soft disabled:opacity-60"
            >
              {removing ? (
                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 size={15} aria-hidden="true" />
              )}
              Delete all orders
            </button>
          )}
        </div>

        {orders.length === 0 ? (
          <div className="mt-3 rounded-2xl border border-dashed border-line bg-surface px-6 py-12 text-center">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-brand-soft text-brand">
              <PackageSearch size={22} aria-hidden="true" />
            </span>
            <p className="mt-4 font-display text-lg font-semibold">No orders yet</p>
            <p className="mx-auto mt-1.5 max-w-sm text-[15px] leading-relaxed text-muted">
              Import a file above, or load the sample orders to try it out.
            </p>
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-line bg-surface shadow-sm">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead className="border-b border-line bg-sunken text-xs text-muted">
                <tr>
                  <th className="px-3 py-2 font-semibold">Order</th>
                  <th className="px-3 py-2 font-semibold">Email</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                  <th className="px-3 py-2 font-semibold">Items</th>
                  <th className="px-3 py-2 font-semibold">Carrier / tracking</th>
                  <th className="px-3 py-2 font-semibold">Expected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {orders.map((order) => (
                  <tr key={order.id} className="align-top">
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{order.orderNumber}</td>
                    <td className="break-all px-3 py-2">{order.email}</td>
                    <td className="whitespace-nowrap px-3 py-2">{STATUS_LABEL[order.status]}</td>
                    <td className="px-3 py-2">{order.items || <span className="text-muted">-</span>}</td>
                    <td className="px-3 py-2">
                      {order.carrier || order.trackingNumber ? (
                        <>
                          {order.carrier}
                          {order.trackingNumber && (
                            <span className="block font-mono text-xs text-muted">{order.trackingNumber}</span>
                          )}
                        </>
                      ) : (
                        <span className="text-muted">-</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {order.estimatedDelivery || <span className="text-muted">-</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
