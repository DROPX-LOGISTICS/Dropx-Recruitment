"use client";

import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import SearchableAdSelect from "./SearchableAdSelect";
import styles from "./InterviewScheduleDialog.module.css";
import { recruitmentClientHeaders } from "@/lib/recruitment-client-headers";
import {
  cleanInterviewText,
  interviewDestinationIssues,
  isInterviewScheduleStatus,
  normalizeInterviewContactMobile,
  sameInterviewMobile,
  type InterviewDestinationInput,
  type InterviewDestinationOptions,
  type InterviewStationOption
} from "@/lib/interview-destination";

export type InterviewScheduleDetails = {
  interviewAt: string;
  remarks: string;
  interviewDestination?: InterviewDestinationInput | null;
};

type Props = {
  lead: { id: string; full_name: string | null; status: string; follow_up_at: string | null; recruitment_locations: { code: string; name: string } | null };
  title: string;
  token: string;
  menu: string;
  close: () => void;
  /** Resolves to an error message, or nothing once saved. */
  save: (details: InterviewScheduleDetails) => Promise<string | void>;
};

function toLocalInput(value: string | null) {
  const date = new Date(value ?? "");
  if (!Number.isFinite(date.getTime()) || date.getTime() < Date.now()) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export default function InterviewScheduleDialog({ lead, title, token, menu, close, save }: Props) {
  const id = useId();
  const dialog = useRef<HTMLElement>(null);
  const [when, setWhen] = useState(() => isInterviewScheduleStatus(lead.status) ? toLocalInput(lead.follow_up_at) : "");
  const [remarks, setRemarks] = useState("");
  const [options, setOptions] = useState<InterviewDestinationOptions | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [stationId, setStationId] = useState("");
  const [name, setName] = useState("");
  const [nameEdited, setNameEdited] = useState(false);
  const [mobile, setMobile] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector<HTMLInputElement>("input")?.focus();
    return () => previous?.focus?.();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError("");
    fetch(`/api/recruitment/leads/${lead.id}/interview-destination?menu=${encodeURIComponent(menu)}`, {
      headers: recruitmentClientHeaders(token), cache: "no-store", signal: controller.signal
    }).then(async (response) => {
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Unable to load station contacts.");
      const data = payload as InterviewDestinationOptions;
      const selected = data.current?.location_id ?? data.leadLocationId ?? "";
      const station = data.stations.find((item) => item.id === selected);
      setOptions(data);
      setStationId(station ? selected : "");
      const custom = data.current?.contact_changed ? data.current : null;
      setMobile(custom ? custom.poc_mobile ?? "" : station?.contactMobile ?? "");
      setName(custom ? custom.poc_name ?? "" : station?.contactName ?? "");
      setNameEdited(Boolean(custom));
    }).catch((caught) => {
      if (!controller.signal.aborted) setLoadError(caught instanceof Error ? caught.message : "Unable to load station contacts.");
    });
    return () => controller.abort();
  }, [lead.id, menu, token, attempt]);

  const station = options?.stations.find((item) => item.id === stationId);
  const assigned = options?.stations.find((item) => item.id === options.leadLocationId);
  const stationChoices = useMemo(() => (options?.stations ?? []).map((item) => ({
    value: item.id,
    label: `${item.code} — ${item.name}${item.id === options?.leadLocationId ? " (assigned)" : ""}${item.active ? "" : " (inactive)"}`
  })), [options]);

  function choose(next: InterviewStationOption | undefined) {
    setStationId(next?.id ?? "");
    setName(next?.contactName ?? "");
    setMobile(next?.contactMobile ?? "");
    setNameEdited(false);
    setError("");
  }
  function changeMobile(next: string) {
    setMobile(next);
    setError("");
    if (!nameEdited && station) setName(sameInterviewMobile(next, station.contactMobile) ? station.contactName : "");
  }

  const stationChanged = Boolean(options && station && station.id !== options.leadLocationId);
  const mobileChanged = Boolean(station && !sameInterviewMobile(mobile, station.contactMobile));
  const typedName = cleanInterviewText(name);
  const effectiveName = !station ? "" : mobileChanged ? (typedName === station.contactName ? "" : typedName) : (typedName || station.contactName);
  const contactChanged = Boolean(station && (mobileChanged || effectiveName !== station.contactName));
  const changed = stationChanged || contactChanged;
  const mobileInvalid = mobileChanged && !normalizeInterviewContactMobile(mobile);
  const issues = options ? interviewDestinationIssues(options.whatsapp, {
    address: station?.address ?? "", mapLink: station?.mapLink ?? "", contactMobile: mobile
  }) : [];
  const blocked = changed && (mobileInvalid || issues.length > 0);
  const loading = !options && !loadError;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current || loading || blocked) return;
    const date = new Date(when);
    if (!when || !Number.isFinite(date.getTime())) { setError("Choose the interview date and time."); return; }
    submitting.current = true;
    setSaving(true);
    setError("");
    try {
      const failure = await save({
        interviewAt: date.toISOString(),
        remarks,
        // Without loaded options the server keeps any earlier choice.
        ...(options ? {
          interviewDestination: changed && station
            ? { locationId: station.id, contactName: effectiveName, contactMobile: cleanInterviewText(mobile) }
            : null
        } : {})
      });
      if (failure) setError(failure);
      else close();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to update lead.");
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return createPortal(<div className={`modal-backdrop ${styles.backdrop}`} onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) close(); }}>
    <section ref={dialog} className={`modal ${styles.dialog}`} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}
      onKeyDown={(event) => { if (event.key === "Escape" && !saving) close(); }}>
      <header className={`modal-header ${styles.header}`}>
        <div><h2 id={`${id}-title`}>{title}</h2><p>{lead.full_name || "Unnamed candidate"} · Assigned station: {lead.recruitment_locations?.code || "Unmapped"}</p></div>
        <button type="button" aria-label="Close" disabled={saving} onClick={close}>×</button>
      </header>
      <form onSubmit={(event) => void submit(event)} noValidate>
        <div className={styles.body}>
          <label className={styles.field}>Interview date and time
            <input type="datetime-local" required value={when} disabled={saving} onChange={(event) => { setWhen(event.target.value); setError(""); }}/>
          </label>

          {loading ? <p className={styles.note} role="status">Loading station contacts…</p> : null}
          {loadError ? <div className={styles.warning} role="alert">{loadError} You can retry, or save with the station details already set for this candidate. <button type="button" className={styles.link} onClick={() => setAttempt((value) => value + 1)}>Retry</button></div> : null}

          {options ? <>
            <SearchableAdSelect label="Interview station" value={stationId} options={stationChoices} placeholder="Choose a station" disabled={saving}
              onChange={(value) => { if (value !== stationId) choose(options.stations.find((item) => item.id === value)); }}/>
            <div className={styles.pair}>
              <label className={styles.field}>Station contact mobile
                <input type="tel" inputMode="tel" autoComplete="off" maxLength={20} placeholder="10-digit mobile" value={mobile} disabled={saving || !station}
                  aria-invalid={mobileInvalid && Boolean(mobile.trim())} onChange={(event) => changeMobile(event.target.value)}/>
              </label>
              <label className={styles.field}>Station contact name
                <input autoComplete="off" maxLength={160} placeholder="Optional" value={name} disabled={saving || !station}
                  onChange={(event) => { setName(event.target.value); setNameEdited(true); setError(""); }}/>
              </label>
            </div>
            {mobileInvalid && mobile.trim() ? <p className={styles.error} role="alert">Enter a valid 10-digit mobile number for the station contact.</p> : null}

            <div className={styles.preview}>
              <div className={styles.previewHead}>
                <b>{options.whatsapp.enabled ? "Sent to the candidate on WhatsApp" : "Interview details"}</b>
                {changed ? <button type="button" className={styles.link} disabled={saving} onClick={() => choose(assigned)}>Reset to default</button> : null}
              </div>
              <dl>
                <div><dt>Address</dt><dd>{station?.address || "—"}{station?.mapLink ? <> · <a href={station.mapLink} target="_blank" rel="noreferrer">View map</a></> : null}</dd></div>
                <div><dt>Contact</dt><dd>{(mobileChanged ? normalizeInterviewContactMobile(mobile) : station?.contactMobile) || "—"}{effectiveName ? <small> ({effectiveName}, name is not included in the message)</small> : null}</dd></div>
              </dl>
            </div>
            {!options.whatsapp.enabled ? <p className={styles.warning}>Interview WhatsApp messages are turned off in Notification Rules. These details will only be saved on the lead.</p> : null}
            {!options.whatsapp.usesStation ? <p className={styles.note}>Notification Rules use one default address for every station.</p> : null}
            {issues.length ? <p className={changed ? styles.error : styles.warning} role="status">{issues.join(" ")} {changed ? "Fix this before saving." : "If you save now, the status is updated but no WhatsApp message is sent."}</p> : null}
            <p className={styles.note}>Changes apply to this candidate&apos;s interview only. The lead stays assigned to {lead.recruitment_locations?.code || "its current station"} and Station Contacts is not edited.</p>
          </> : null}

          <label className={styles.field}>Remarks
            <input placeholder="Optional" maxLength={2000} value={remarks} disabled={saving} onChange={(event) => setRemarks(event.target.value)}/>
          </label>
          {error ? <p className={styles.error} role="alert">{error}</p> : null}
        </div>
        <footer className={styles.footer}>
          <button type="button" disabled={saving} onClick={close}>Cancel</button>
          <button type="submit" className="primary-action" disabled={saving || loading || blocked || !when}>{saving ? "Saving…" : "Save"}</button>
        </footer>
      </form>
    </section>
  </div>, document.body);
}
