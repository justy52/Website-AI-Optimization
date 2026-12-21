"use client";

import { useState } from "react";

import { useFormStatus } from "react-dom";

import { serviceOrderAction } from "./actions";

type Website = { id: string; label: string; clientId: string };
type Plan = { value: string; name: string; price: string };

async function fingerprint(file: File) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function SubmitButton({ disabled, mode }: { disabled: boolean; mode: string }) {
  const { pending } = useFormStatus();
  return (
    <button className="mx-btn mx-form-wide" disabled={disabled || pending} type="submit">
      {pending ? "Saving…" : mode === "live" ? "Record this monthly plan" : "Record this test monthly plan"}
    </button>
  );
}

export function PlanForm({
  clients,
  websites,
  plans,
  mode,
  termsVersion,
  today,
}: {
  clients: Array<{ id: string; name: string }>;
  websites: Website[];
  plans: Plan[];
  mode: "test" | "live";
  termsVersion?: string;
  today: string;
}) {
  const [clientId, setClientId] = useState(clients[0]?.id ?? "");
  const [plan, setPlan] = useState(plans[0]?.value ?? "");
  const [hash, setHash] = useState("");
  const [fileNote, setFileNote] = useState("");
  const clientWebsites = websites.filter((website) => website.clientId === clientId);
  const chosen = plans.find((candidate) => candidate.value === plan);

  async function chooseFile(file: File | undefined) {
    setHash("");
    if (!file) return setFileNote("");
    if (file.size > 50 * 1024 * 1024) return setFileNote("That file is larger than 50 MB. Choose a smaller copy.");
    try {
      setHash(await fingerprint(file));
      setFileNote(`Fingerprint recorded for ${file.name}. The file itself stays on your computer.`);
    } catch {
      setFileNote("The file could not be read. Try choosing it again.");
    }
  }

  return (
    <form action={serviceOrderAction} className="mx-form">
      <input name="action" type="hidden" value="plan-create" />
      <input name="scopeSha256" type="hidden" value={hash} />
      <label>
        Client
        <select className="mx-input" name="clientId" onChange={(event) => setClientId(event.target.value)} required value={clientId}>
          {clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
        </select>
      </label>
      <label>
        Website
        <select className="mx-input" key={clientId} name="websiteId" required>
          {clientWebsites.map((website) => <option key={website.id} value={website.id}>{website.label}</option>)}
        </select>
        {clientWebsites.length === 0 ? <span className="mx-help">This client has no website yet. Add one on the client&apos;s page first.</span> : null}
      </label>
      <label>
        Plan they signed up for
        <select className="mx-input" name="plan" onChange={(event) => setPlan(event.target.value)} value={plan}>
          {plans.map((candidate) => <option key={candidate.value} value={candidate.value}>{candidate.name}</option>)}
        </select>
      </label>
      <div className="mx-form-fact">
        <span>Price</span>
        <strong>{chosen?.price} a month</strong>
        <span className="mx-help">Charged to the customer&apos;s card every month until the plan is stopped.</span>
      </div>
      <label>
        Customer&apos;s email for receipts
        <input autoComplete="off" className="mx-input" maxLength={254} name="customerEmail" required type="email" />
      </label>
      <label>
        Date they signed
        <input className="mx-input" defaultValue={today} max={today} name="signedAt" required type="date" />
      </label>
      <label className="mx-form-wide">
        Name of the signed agreement
        <input className="mx-input" maxLength={200} minLength={3} name="scopeReference" placeholder="For example: Aloha Fence Growth plan agreement, signed 12 Nov 2026" required />
      </label>
      <label className="mx-form-wide">
        The signed agreement file (PDF, scan or photo)
        <input accept=".pdf,image/*,.doc,.docx" className="mx-input" onChange={(event) => void chooseFile(event.target.files?.[0])} required type="file" />
        <span className="mx-help">
          {fileNote || "Nothing is uploaded. The app records a fingerprint of the file so the exact signed version can be proven later."}
        </span>
      </label>
      {termsVersion ? (
        <div className="mx-form-fact">
          <span>Monthly plan terms version</span>
          <strong>{termsVersion}</strong>
          <input name="termsVersion" type="hidden" value={termsVersion} />
        </div>
      ) : (
        <label>
          Monthly plan terms version
          <input className="mx-input" maxLength={200} minLength={3} name="termsVersion" required />
        </label>
      )}
      <label className="mx-form-check mx-form-wide">
        <input name="signatureVerified" required type="checkbox" />
        <span>I have checked that the agreement is signed by the customer, and that it covers this plan, its monthly price and how to cancel.</span>
      </label>
      <SubmitButton disabled={!hash || clientWebsites.length === 0 || !chosen} mode={mode} />
    </form>
  );
}
