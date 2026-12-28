import { redirect } from "next/navigation";

import { HandymanLoginForm } from "@/components/handyman/HandymanLoginForm";
import { handymanViewer } from "@/lib/handyman-session";

export const dynamic = "force-dynamic";

export const metadata = { title: "HANDYMAN" };

/** Ruben's door. Anyone already signed in to the app goes straight through. */
export default async function HandymanLoginPage() {
  if (await handymanViewer()) redirect("/handyman");
  return (
    <main className="rise mx-auto flex min-h-[calc(100dvh-9rem)] max-w-md flex-col justify-center">
      <header className="mb-8 text-center">
        <span className="ch-mark mx-auto mb-6 h-20" aria-hidden />
        <p className="label">CH Projects</p>
        <h1 className="text-metric mt-2 font-medium">Handyman</h1>
      </header>
      <HandymanLoginForm />
    </main>
  );
}
