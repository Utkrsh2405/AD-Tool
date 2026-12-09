"use client";
import { useState, useTransition } from "react";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { setNotifyMeAction } from "@/server/integrations-hub/actions";

export function NotifyMe({ tile, name, initial, canEdit }: { tile: string; name: string; initial: boolean; canEdit: boolean }) {
  const [on, setOn] = useState(initial);
  const [pending, start] = useTransition();
  const change = (v: boolean) => {
    setOn(v);
    start(async () => {
      const r = await setNotifyMeAction({ tile, on: v });
      if (r.ok) toast.success(r.message);
      else {
        setOn(!v);
        toast.error(r.error);
      }
    });
  };
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-muted">Tell me when ready</span>
      <Switch checked={on} onChange={change} label={`Tell me when ${name} is ready`} disabled={pending || !canEdit} />
    </div>
  );
}
