'use client';
import {
  type AdminMe,
  ApiError,
  type CallOptions,
  type Endpoint,
  type RequestOf,
  type ResponseOf,
  adminCreditEndpoints,
} from '@stylist/contracts';
import { fa, type MessageKey, t } from '@stylist/i18n';
import { Button, Input, Modal, toFaDigits } from '@stylist/ui';
import { usePathname, useRouter } from 'next/navigation';
import {
  type SubmitEvent,
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { authedCall, messageOf } from './api';

export interface AdminContextValue {
  me: AdminMe;
  /** SUPER_ADMIN: change buttons are shown; SUPPORT only reads (docs/07 §5). */
  canChange: boolean;
  /**
   * Calls a console endpoint. A lapsed console session goes back to /admin/login; a change that
   * needs a fresh step-up asks for the TOTP code once and is retried.
   */
  call: <E extends Endpoint>(
    endpoint: E,
    body?: RequestOf<E>,
    options?: CallOptions,
  ) => Promise<ResponseOf<E>>;
}

const AdminContext = createContext<AdminContextValue | null>(null);

export function useAdmin(): AdminContextValue {
  const value = useContext(AdminContext);
  if (!value) throw new Error('useAdmin outside the admin layout');
  return value;
}

/** Context with the step-up dialog; rendered by the admin layout once the session is open. */
export function AdminProvider({ me, children }: { me: AdminMe; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [asking, setAsking] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const waiting = useRef<{ resolve: () => void; reject: (e: unknown) => void } | null>(null);

  const askStepUp = useCallback(
    () =>
      new Promise<void>((resolve, reject) => {
        waiting.current = { resolve, reject };
        setCode('');
        setError(null);
        setAsking(true);
      }),
    [],
  );

  const call = useCallback(
    async <E extends Endpoint>(endpoint: E, body?: RequestOf<E>, options?: CallOptions) => {
      try {
        return await authedCall(endpoint, body, options);
      } catch (err) {
        if (err instanceof ApiError && err.code === 'ADMIN_SESSION_REQUIRED') {
          router.replace(`/admin/login?next=${encodeURIComponent(pathname)}`);
        }
        if (err instanceof ApiError && err.code === 'STEP_UP_REQUIRED') {
          await askStepUp();
          return authedCall(endpoint, body, options);
        }
        throw err;
      }
    },
    [askStepUp, pathname, router],
  );

  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await authedCall(adminCreditEndpoints.stepUp, { code: toLatinDigits(code) });
      setAsking(false);
      waiting.current?.resolve();
      waiting.current = null;
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    setAsking(false);
    waiting.current?.reject(new ApiError('STEP_UP_REQUIRED', t('admin.stepUp.intro'), 403));
    waiting.current = null;
  }

  const value = useMemo<AdminContextValue>(
    () => ({ me, canChange: me.role === 'SUPER_ADMIN', call }),
    [me, call],
  );

  return (
    <AdminContext.Provider value={value}>
      {children}
      <Modal
        open={asking}
        title={t('admin.stepUp.title')}
        closeLabel={t('common.close')}
        onClose={cancel}
      >
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
          <p className="text-sm text-gray-600">{t('admin.stepUp.intro')}</p>
          <Input
            label={t('admin.login.code')}
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
            }}
            inputMode="numeric"
            autoComplete="one-time-code"
            dir="ltr"
            error={error ?? undefined}
            data-testid="stepup-code"
          />
          <Button type="submit" loading={busy}>
            {t('admin.stepUp.submit')}
          </Button>
        </form>
      </Modal>
    </AdminContext.Provider>
  );
}

const FA = '۰۱۲۳۴۵۶۷۸۹';
const AR = '٠١٢٣٤٥٦٧٨٩';

/** Persian and Arabic digits to ASCII (amounts and codes may be typed either way). */
export function toLatinDigits(s: string): string {
  return s.replace(/[۰-۹٠-٩]/g, (d) => {
    const i = FA.indexOf(d);
    return String(i >= 0 ? i : AR.indexOf(d));
  });
}

/** A positive whole amount typed in any digits (thousands separators allowed), or null. */
export function parseAmount(s: string): number | null {
  const clean = toLatinDigits(s).replace(/[\s,٬]/g, '');
  if (!/^\d{1,7}$/.test(clean)) return null;
  const n = Number(clean);
  return n > 0 ? n : null;
}

export const faN = (n: number) => toFaDigits(n.toLocaleString('en-US').replace(/,/g, '٬'));

/** A key per form submission (the grant's Idempotency-Key). */
export function newIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Loads console data on mount and when `fetcher` changes; `reload` fetches again. */
export function useAdminData<T>(fetcher: () => Promise<T>): {
  data: T | null;
  error: string | null;
  reload: () => Promise<void>;
  setData: (value: T) => void;
} {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(
    () =>
      fetcher().then(
        (value) => {
          setData(value);
          setError(null);
        },
        (err: unknown) => {
          setError(messageOf(err));
        },
      ),
    [fetcher],
  );
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, reload, setData };
}

/** A date input value (YYYY-MM-DD) as an ISO instant at the start or end of that Tehran day. */
export function tehranDay(day: string, end = false): string {
  return new Date(`${day}T${end ? '23:59:59' : '00:00:00'}+03:30`).toISOString();
}

/** Persian label of a job status (console job pages). */
export function jobTypeLabel(type: string): string {
  const labels: Record<string, string> = fa.credits.jobTypes;
  return Object.hasOwn(labels, type) ? (labels[type] ?? type) : type;
}
export const jobStatusLabel = (s: string): string => t(`admin.jobs.status${s}` as MessageKey);

/** Persian label of a feedback reason code; other codes (QC verdicts, fallbacks) stay as they are. */
export function reasonLabel(code: string): string {
  try {
    return t(`feedbackReasons.${code}` as MessageKey);
  } catch {
    return code;
  }
}
