"use client";

import { useState, useTransition, type DragEvent, type ReactNode } from "react";
import { saveDashboardLayoutAction } from "@/app/dashboard-actions";
import { dashboardWidgets, defaultLayout, moveItem, type LayoutItem, type WidgetId } from "@/lib/dashboard-layout";

export function DashboardLayoutEditor({
  workspaceId,
  initialLayout,
  widgets,
  canEdit,
}: {
  workspaceId: string;
  initialLayout: LayoutItem[];
  widgets: Record<WidgetId, ReactNode>;
  canEdit: boolean;
}) {
  const [layout, setLayout] = useState(initialLayout);
  const [saved, setSaved] = useState(initialLayout);
  const [editing, setEditing] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const update = (index: number, change: Partial<LayoutItem>) =>
    setLayout((items) => items.map((item, itemIndex) => (itemIndex === index ? { ...item, ...change } : item)));

  const onDrop = (event: DragEvent, index: number) => {
    event.preventDefault();
    if (dragIndex !== null) setLayout((items) => moveItem(items, dragIndex, index));
    setDragIndex(null);
    setOverIndex(null);
  };

  const save = () => {
    setError(null);
    startTransition(async () => {
      try {
        await saveDashboardLayoutAction(workspaceId, { widgets: layout });
        setSaved(layout);
        setEditing(false);
      } catch {
        setError("Layout could not be saved. Check your access and try again.");
      }
    });
  };

  const visible = editing ? layout : layout.filter((item) => !item.hidden);

  return (
    <div className="dashboard-layout">
      {canEdit ? (
        <div className="layout-toolbar">
          {editing ? (
            <>
              <span className="layout-hint">Drag widgets to reorder, or use the arrows. Changes apply to everyone in this workspace.</span>
              <button className="button button-light" type="button" onClick={() => setLayout(defaultLayout())} disabled={pending}>Reset</button>
              <button className="button button-light" type="button" onClick={() => { setLayout(saved); setEditing(false); setError(null); }} disabled={pending}>Cancel</button>
              <button className="button button-primary" type="button" onClick={save} disabled={pending}>{pending ? "Saving…" : "Save layout"}</button>
            </>
          ) : (
            <button className="button button-light" type="button" onClick={() => setEditing(true)}>Customize layout</button>
          )}
        </div>
      ) : null}
      {error ? <div className="notice notice-error" role="alert">{error}</div> : null}
      <div className={`widget-grid${editing ? " editing" : ""}`}>
        {visible.map((item) => {
          const index = layout.indexOf(item);
          const label = dashboardWidgets[item.id].label;
          return (
            <div
              key={item.id}
              className={`widget-slot widget-${item.size}${item.hidden ? " widget-hidden" : ""}${overIndex === index && dragIndex !== index ? " drop-target" : ""}${dragIndex === index ? " dragging" : ""}`}
              data-widget={item.id}
              draggable={editing}
              onDragStart={editing ? (event) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", item.id); setDragIndex(index); } : undefined}
              onDragOver={editing ? (event) => { event.preventDefault(); setOverIndex(index); } : undefined}
              onDragEnd={editing ? () => { setDragIndex(null); setOverIndex(null); } : undefined}
              onDrop={editing ? (event) => onDrop(event, index) : undefined}
            >
              {editing ? (
                <div className="widget-controls">
                  <span className="drag-handle" aria-hidden="true">⠿</span>
                  <strong>{label}</strong>
                  <button type="button" aria-label={`Move ${label} up`} onClick={() => setLayout((items) => moveItem(items, index, index - 1))} disabled={index === 0}>↑</button>
                  <button type="button" aria-label={`Move ${label} down`} onClick={() => setLayout((items) => moveItem(items, index, index + 1))} disabled={index === layout.length - 1}>↓</button>
                  <button type="button" onClick={() => update(index, { size: item.size === "full" ? "half" : "full" })}>{item.size === "full" ? "Half width" : "Full width"}</button>
                  <button type="button" onClick={() => update(index, { hidden: !item.hidden })}>{item.hidden ? "Show" : "Hide"}</button>
                </div>
              ) : null}
              <div className="widget-body">{widgets[item.id]}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
