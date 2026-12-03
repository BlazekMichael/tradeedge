import Link from 'next/link';
import { AppShell, Notice, btn, input } from './ui';

export function AuthForm(props: {
  title: string;
  action: (fd: FormData) => Promise<void>;
  submit: string;
  error?: string;
  message?: string;
  next?: string;
  footer: { text: string; href: string; label: string };
  newPassword?: boolean;
}) {
  return (
    <AppShell email={null}>
    <div className="mx-auto max-w-sm py-4">
      <h1 className="mb-6 text-base">{props.title}</h1>
      <div className="mb-4 space-y-2">
        {props.error && <Notice kind="error">{props.error}</Notice>}
        {props.message && <Notice kind="info">{props.message}</Notice>}
      </div>
      <form action={props.action} className="space-y-3">
        {props.next && <input type="hidden" name="next" value={props.next} />}
        <label className="block text-lg">
          Email
          <input className={input} type="email" name="email" required autoComplete="email" />
        </label>
        <label className="block text-lg">
          Password
          <input
            className={input}
            type="password"
            name="password"
            required
            minLength={props.newPassword ? 8 : undefined}
            autoComplete={props.newPassword ? 'new-password' : 'current-password'}
          />
        </label>
        <button className={`${btn} w-full`}>{props.submit}</button>
      </form>
      <p className="mt-4 text-lg">
        {props.footer.text}{' '}
        <Link className="underline" href={props.footer.href}>
          {props.footer.label}
        </Link>
      </p>
    </div>
    </AppShell>
  );
}
