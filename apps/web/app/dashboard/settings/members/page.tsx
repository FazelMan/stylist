'use client';
import { type MemberView, normalizeIranMobile, shopEndpoints } from '@stylist/contracts';
import { errorMessage, t } from '@stylist/i18n';
import { Button, Input, Modal, Select, Skeleton, formatPhoneFa, useToast } from '@stylist/ui';
import { type SubmitEvent, useCallback, useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../../../lib/api';
import { useDashboard, useShop } from '../../../../lib/dashboard-context';

const ROLE_OPTIONS = [
  { value: 'EDITOR', label: t('roles.EDITOR') },
  { value: 'VIEWER', label: t('roles.VIEWER') },
];

export default function MembersSettingsPage() {
  const shop = useShop();
  const { me } = useDashboard();
  const toast = useToast();
  const isOwner = shop.role === 'OWNER';
  const [members, setMembers] = useState<MemberView[] | null>(null);
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<'EDITOR' | 'VIEWER'>('EDITOR');
  const [phoneError, setPhoneError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<MemberView | null>(null);

  const fetchMembers = useCallback(
    () => authedCall(shopEndpoints.members, undefined, { params: { shopId: shop.id } }),
    [shop.id],
  );
  const load = async () => {
    setMembers((await fetchMembers()).members);
  };

  useEffect(() => {
    fetchMembers()
      .then((res) => {
        setMembers(res.members);
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
  }, [fetchMembers, toast]);

  async function invite(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const e164 = normalizeIranMobile(phone);
    if (!e164) {
      setPhoneError(errorMessage('PHONE_INVALID'));
      return;
    }
    setPhoneError(undefined);
    setBusy(true);
    try {
      await authedCall(
        shopEndpoints.inviteMember,
        { phone: e164, role },
        { params: { shopId: shop.id } },
      );
      setPhone('');
      toast.show(t('members.added'), 'success');
      await load();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function remove(member: MemberView) {
    setBusy(true);
    try {
      await authedCall(shopEndpoints.removeMember, undefined, {
        params: { shopId: shop.id, userId: member.userId },
      });
      toast.show(t('members.removed'), 'success');
      setRemoving(null);
      await load();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-5 rounded-xl bg-white p-4 shadow-sm sm:p-6">
      <h1 className="text-xl font-bold">{t('members.title')}</h1>
      {members ? (
        <ul className="flex flex-col divide-y divide-gray-100" data-testid="members">
          {members.map((m) => (
            <li key={m.userId} className="flex items-center justify-between gap-2 py-3">
              <div className="min-w-0">
                <p className="truncate">
                  {formatPhoneFa(m.phone)} {m.userId === me.id ? t('members.you') : null}
                </p>
                <p className="text-sm text-gray-500">{t(`roles.${m.role}`)}</p>
              </div>
              {isOwner && m.role !== 'OWNER' ? (
                <Button
                  variant="ghost"
                  className="text-red-600"
                  onClick={() => {
                    setRemoving(m);
                  }}
                >
                  {t('common.remove')}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <Skeleton className="h-24 w-full" />
      )}

      {isOwner ? (
        <form onSubmit={(e) => void invite(e)} className="flex flex-col gap-3" noValidate>
          <h2 className="font-bold">{t('members.invite')}</h2>
          <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
            <Input
              label={t('members.phone')}
              type="tel"
              inputMode="tel"
              dir="ltr"
              placeholder={t('auth.phonePlaceholder')}
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
              }}
              error={phoneError}
            />
            <Select
              label={t('members.role')}
              options={ROLE_OPTIONS}
              value={role}
              onChange={(e) => {
                setRole(e.target.value === 'VIEWER' ? 'VIEWER' : 'EDITOR');
              }}
            />
          </div>
          <p className="text-sm text-gray-500">{t('members.inviteHint')}</p>
          <Button type="submit" loading={busy} className="self-start">
            {t('members.invite')}
          </Button>
        </form>
      ) : (
        <p className="text-sm text-gray-500">{t('common.readOnly')}</p>
      )}

      <Modal
        open={removing !== null}
        title={t('common.remove')}
        closeLabel={t('common.close')}
        onClose={() => {
          setRemoving(null);
        }}
      >
        <div className="flex flex-col gap-4">
          <p>
            {removing ? t('members.removeConfirm', { phone: formatPhoneFa(removing.phone) }) : null}
          </p>
          <div className="flex gap-2">
            <Button loading={busy} onClick={() => void (removing && remove(removing))}>
              {t('common.confirm')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setRemoving(null);
              }}
            >
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
