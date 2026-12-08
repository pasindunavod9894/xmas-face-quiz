"use client";
import { useState } from "react";
import { setHostPassword } from "@/lib/useHost";

export default function HostLogin() {
  const [input, setInput] = useState("");
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <form
        className="card w-full max-w-sm space-y-4 p-6"
        onSubmit={(e) => {
          e.preventDefault();
          setHostPassword(input);
        }}
      >
        <h1 className="font-display text-3xl font-bold gold-text">Host login</h1>
        <input className="input" type="password" placeholder="Host password" value={input} onChange={(e) => setInput(e.target.value)} autoFocus />
        <button className="btn btn-gold w-full">Enter</button>
      </form>
    </main>
  );
}
