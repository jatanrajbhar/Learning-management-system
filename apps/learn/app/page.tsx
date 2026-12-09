import { redirect } from 'next/navigation';

// The student platform has no public home page: signed-in students go to the dashboard,
// everyone else is sent to sign in by proxy.ts.
export default function LearnHome() {
  redirect('/dashboard');
}
