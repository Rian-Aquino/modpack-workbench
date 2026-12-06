import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Alert, Button, Card, Group, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import { IconAlertTriangle, IconLogin2, IconUserPlus } from '@tabler/icons-react';
import { goLogin, useCurrentUser } from '../lib/auth';
import { acceptInvite, inviteInfo, type InviteInfo } from '../lib/members';
import { reloadPacks } from '../lib/packs';
import { go } from '../lib/router';
import { notifyError, notifyOk } from '../lib/notify';
import { Page } from '../components/ui';

/** #/join/<code>: accept the invitation to edit a pack. */
export function JoinPage({ token }: { token: string }) {
  const { t } = useTranslation();
  const { user, loading } = useCurrentUser();
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    inviteInfo(token).then(setInfo, (e) => setError((e as Error).message));
  }, [token, user]);

  const accept = async () => {
    setBusy(true);
    try {
      const { packId } = await acceptInvite(token);
      reloadPacks();
      notifyOk(t('pages.join.joined', { name: info?.name }));
      go(`packs/${packId}/versions`);
    } catch (e) {
      notifyError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Page>
      <Card p="xl" maw={520} mx="auto" mt="xl">
        <Stack gap="md">
          <Group gap="sm">
            <ThemeIcon size={40} radius="xl" variant="light">
              <IconUserPlus size={20} />
            </ThemeIcon>
            <Title order={2}>{t('pages.join.title')}</Title>
          </Group>
          {loading ? null : !user ? (
            <>
              <Text c="dimmed">{t('pages.join.signInFirst')}</Text>
              <Button leftSection={<IconLogin2 size={16} />} onClick={goLogin}>
                {t('pages.join.signIn')}
              </Button>
            </>
          ) : error ? (
            <Alert color="red" variant="light" icon={<IconAlertTriangle size={18} />}>
              {error}
            </Alert>
          ) : !info ? null : info.role ? (
            <>
              <Text>
                <Trans i18nKey={info.role === 'owner' ? 'pages.join.alreadyOwner' : 'pages.join.alreadyEditor'} values={{ name: info.name }} components={{ b: <b /> }} />
              </Text>
              <Button variant="light" onClick={() => go(`packs/${info.packId}`)}>
                {t('pages.join.openPack')}
              </Button>
            </>
          ) : (
            <>
              <Text>
                <Trans i18nKey="pages.join.invited" values={{ owner: info.owner, name: info.name }} components={{ b: <b /> }} />
              </Text>
              <Text size="sm" c="dimmed">
                {t('pages.join.explain', { owner: info.owner })}
              </Text>
              <Group>
                <Button leftSection={<IconUserPlus size={16} />} loading={busy} onClick={accept}>
                  {t('pages.join.accept')}
                </Button>
                <Button variant="subtle" color="gray" onClick={() => go('packs')}>
                  {t('pages.join.notNow')}
                </Button>
              </Group>
            </>
          )}
        </Stack>
      </Card>
    </Page>
  );
}
