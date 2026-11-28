"use client";

import { useEffect, useState } from "react";

export default function ContactEmail() {
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then((c) => setEmail(c.contact_email))
      .catch(() => setEmail(null));
  }, []);
  if (!email) return <span>the contact address configured by the operator</span>;
  return <a href={`mailto:${email}`}>{email}</a>;
}
