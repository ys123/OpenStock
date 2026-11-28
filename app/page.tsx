import { redirect } from "next/navigation";

// No public landing page on this private instance: go straight to the app.
// (root)/layout.tsx sends visitors without a session on to /sign-in.
export default function Home() {
    redirect('/dashboard');
}
