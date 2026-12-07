"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Crosshair, MapPin, MapPinOff, Plus } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState, Field, Loading, Pill } from "@/components/app/bits";
import { FormDialog, useRpc } from "@/components/app/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { api, type BuildingFull } from "@/lib/api";
import { useEmployees } from "@/lib/queries";

const MapPicker = dynamic(() => import("./MapPicker"), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Loading map</div>,
});

/** Reads "6.5965, 3.3421" or a Google Maps link. */
export function parseCoords(text: string): [number, number] | null {
  const t = decodeURIComponent(text.trim());
  const m = t.match(/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) ?? t.match(/[?&](?:q|ll|query)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) ?? t.match(/^(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null;
}

export function BuildingsTab({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const buildings = useQuery({ queryKey: ["buildings-full"], queryFn: api.buildingsFull });
  const employees = useEmployees();
  const [edit, setEdit] = useState<BuildingFull | "new" | null>(null);

  if (buildings.isPending) return <Loading />;
  if (buildings.isError) return <ErrorState message="Could not load buildings." onRetry={() => buildings.refetch()} />;

  const staffAt = (id: string) => (employees.data ?? []).filter((e) => e.building_id === id && e.status !== "exited").length;
  const missing = buildings.data.filter((b) => b.active && b.latitude == null).length;

  return (
    <div className="flex flex-col gap-4">
      {missing ? (
        <div className="flex items-start gap-3 rounded-[12px] border border-warning/30 bg-warning-soft px-4 py-3 text-sm">
          <MapPinOff className="mt-0.5 size-4 shrink-0 text-warning" />
          <p>
            <span className="font-medium">{missing} {missing === 1 ? "building has" : "buildings have"} no pin.</span> Nobody can clock in at a building until it has one. Open it and click its spot on the map.
          </p>
        </div>
      ) : null}
      <div className="flex justify-end">
        {canEdit ? (
          <Button className="btn-primary h-10 rounded-[10px]" onClick={() => setEdit("new")}>
            <Plus className="size-4" />
            Add building
          </Button>
        ) : null}
      </div>
      {buildings.data.length === 0 ? (
        <div className="surface">
          <EmptyState title="No buildings yet" body="Add the offices where staff clock in." />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {buildings.data.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => canEdit && setEdit(b)}
              disabled={!canEdit}
              className="surface flex flex-col gap-3 p-5 text-left transition-shadow enabled:hover:shadow-md disabled:cursor-default"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate font-semibold">{b.name}</h3>
                  <p className="truncate text-sm text-muted-foreground">{b.address || "No address"}</p>
                </div>
                {b.code ? <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium">{b.code}</span> : null}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {!b.active ? <Pill>Closed</Pill> : b.latitude != null ? (
                  <Pill tone="success">
                    <MapPin className="size-3" />
                    Pinned, {b.geofence_radius_m} m
                  </Pill>
                ) : (
                  <Pill tone="warning">
                    <MapPinOff className="size-3" />
                    No pin
                  </Pill>
                )}
                {b.shift_start ? <Pill tone="info">Starts {b.shift_start.slice(0, 5)}</Pill> : null}
              </div>
              <p className="tabular text-sm text-muted-foreground">
                {staffAt(b.id)} {staffAt(b.id) === 1 ? "person" : "people"} based here
              </p>
            </button>
          ))}
        </div>
      )}
      {edit ? (
        <BuildingDialog
          building={edit === "new" ? null : edit}
          onClose={() => setEdit(null)}
          onSaved={() => Promise.all([qc.invalidateQueries({ queryKey: ["buildings-full"] }), qc.invalidateQueries({ queryKey: ["buildings"] })])}
        />
      ) : null}
    </div>
  );
}

function BuildingDialog({ building, onClose, onSaved }: { building: BuildingFull | null; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const { busy, run } = useRpc();
  const [name, setName] = useState(building?.name ?? "");
  const [code, setCode] = useState(building?.code ?? "");
  const [address, setAddress] = useState(building?.address ?? "");
  const [lat, setLat] = useState<number | null>(building?.latitude ?? null);
  const [lng, setLng] = useState<number | null>(building?.longitude ?? null);
  const [radius, setRadius] = useState(building?.geofence_radius_m ?? 150);
  const [shift, setShift] = useState(building?.shift_start?.slice(0, 5) ?? "");
  const [grace, setGrace] = useState(building?.grace_minutes != null ? String(building.grace_minutes) : "");
  const [active, setActive] = useState(building?.active ?? true);
  const [paste, setPaste] = useState("");

  function locate() {
    if (!navigator.geolocation) return toast.error("This browser can't share location.");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLat(Number(p.coords.latitude.toFixed(6)));
        setLng(Number(p.coords.longitude.toFixed(6)));
        toast.success(`Pinned where you are (accurate to about ${Math.round(p.coords.accuracy)} m).`);
      },
      () => toast.error("Couldn't get your location. Allow location for this site and try again."),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  async function save() {
    if (!name.trim()) return toast.error("Give the building a name.");
    const res = await run(
      () =>
        api.saveBuilding(building?.id ?? null, {
          name: name.trim(),
          code: code.trim(),
          address: address.trim(),
          latitude: lat,
          longitude: lng,
          geofence_radius_m: radius,
          shift_start: shift,
          grace_minutes: grace === "" ? "" : Number(grace),
          active,
        }),
      { after: onSaved, success: building ? "Building saved." : "Building added." },
    );
    if (res.ok) onClose();
  }

  return (
    <FormDialog open onClose={onClose} title={building ? building.name : "Add building"} description="Click the map where the building is. Staff can clock in anywhere inside the circle." onSubmit={save} busy={busy} wide>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_120px]">
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Aviation House" />
        </Field>
        <Field label="Code">
          <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="AVH" maxLength={8} />
        </Field>
      </div>
      <Field label="Address">
        <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street, area, city" />
      </Field>

      <div className="flex flex-col gap-2">
        <div className="h-72 overflow-hidden rounded-[12px] border border-border">
          <MapPicker
            lat={lat}
            lng={lng}
            radius={radius}
            onPick={(a, b) => {
              setLat(a);
              setLng(b);
            }}
          />
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            onBlur={() => {
              if (!paste.trim()) return;
              const c = parseCoords(paste);
              if (c) {
                setLat(c[0]);
                setLng(c[1]);
                setPaste("");
              } else toast.error("Paste coordinates like 6.5965, 3.3421 or a Google Maps link.");
            }}
            placeholder="Or paste coordinates or a Google Maps link"
            className="flex-1"
          />
          <Button type="button" variant="outline" onClick={locate}>
            <Crosshair className="size-4" />
            Use my location
          </Button>
        </div>
        <p className="tabular text-xs text-muted-foreground">
          {lat != null && lng != null ? `Pin: ${lat}, ${lng}` : "No pin yet."}
          {lat != null ? (
            <button
              type="button"
              className="ml-2 text-danger hover:underline"
              onClick={() => {
                setLat(null);
                setLng(null);
              }}
            >
              Remove pin
            </button>
          ) : null}
        </p>
      </div>

      <Field label={`Clock-in area: ${radius} m around the pin`} hint="FinchTrack used 150 m. Bigger for campuses, smaller in dense areas.">
        <input type="range" min={25} max={500} step={5} value={radius} onChange={(e) => setRadius(Number(e.target.value))} className="w-full accent-[var(--primary)]" aria-label="Clock-in radius in metres" />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Shift start (optional)" hint="Leave empty to use the company's.">
          <Input type="time" value={shift} onChange={(e) => setShift(e.target.value)} />
        </Field>
        <Field label="Grace minutes (optional)">
          <Input type="number" min={0} max={180} value={grace} onChange={(e) => setGrace(e.target.value)} placeholder="Company's" />
        </Field>
      </div>
      <div className="flex items-center justify-between rounded-[12px] border border-border px-4 py-3">
        <div>
          <p className="text-sm font-medium">Open</p>
          <p className="text-xs text-muted-foreground">Closed buildings can&apos;t be used to clock in.</p>
        </div>
        <Switch checked={active} onCheckedChange={setActive} aria-label="Building open" />
      </div>
    </FormDialog>
  );
}
