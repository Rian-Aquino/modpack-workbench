import { useEffect, useState } from 'react';
import { Alert, Button, Card, Group, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import { IconAlertTriangle, IconLogin2, IconUserPlus } from '@tabler/icons-react';
import { goLogin, useCurrentUser } from '../lib/auth';
import { acceptInvite, inviteInfo, type InviteInfo } from '../lib/members';
import { reloadPacks } from '../lib/packs';
import { go } from '../lib/router';
import { notifyError, notifyOk } from '../lib/notify';
import { Page } from '../components/ui';

/** #/join/<código>: aceitar o convite para editar um pack. */
export function JoinPage({ token }: { token: string }) {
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
      notifyOk(`Agora você edita “${info?.name}”.`);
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
            <Title order={2}>Convite para editar um pack</Title>
          </Group>
          {loading ? null : !user ? (
            <>
              <Text c="dimmed">Entre na sua conta (ou crie uma) para aceitar o convite.</Text>
              <Button leftSection={<IconLogin2 size={16} />} onClick={goLogin}>
                Entrar
              </Button>
            </>
          ) : error ? (
            <Alert color="red" variant="light" icon={<IconAlertTriangle size={18} />}>
              {error}
            </Alert>
          ) : !info ? null : info.role ? (
            <>
              <Text>
                Você já {info.role === 'owner' ? 'é dono' : 'edita'} de <b>{info.name}</b>.
              </Text>
              <Button variant="light" onClick={() => go(`packs/${info.packId}`)}>
                Abrir o pack
              </Button>
            </>
          ) : (
            <>
              <Text>
                <b>{info.owner}</b> convidou você para editar <b>{info.name}</b>.
              </Text>
              <Text size="sm" c="dimmed">
                Como editor, você mexe no rascunho, manda mudanças pela sua instância de desenvolvedor e publica versões. O pack continua sendo de {info.owner}.
              </Text>
              <Group>
                <Button leftSection={<IconUserPlus size={16} />} loading={busy} onClick={accept}>
                  Entrar como editor
                </Button>
                <Button variant="subtle" color="gray" onClick={() => go('packs')}>
                  Agora não
                </Button>
              </Group>
            </>
          )}
        </Stack>
      </Card>
    </Page>
  );
}
