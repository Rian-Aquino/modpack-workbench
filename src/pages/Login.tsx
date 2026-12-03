import { useEffect, useState } from 'react';
import { Alert, Anchor, Box, Button, Center, Divider, Group, Paper, PasswordInput, Stack, Text, TextInput, Title } from '@mantine/core';
import type { ReactNode } from 'react';
import { BrandMark } from '../components/ui';
import { authClient, afterLoginTarget, useCurrentUser } from '../lib/auth';
import { api } from '../lib/api';

/** Rótulos dos provedores sociais. Para um provedor novo: habilite no servidor (server/src/auth.ts + .env) e adicione aqui. */
const PROVIDER_LABEL: Record<string, string> = {
  google: 'Google',
  discord: 'Discord',
  github: 'GitHub',
  microsoft: 'Microsoft',
};

export function LoginPage() {
  const { user } = useCurrentUser();
  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [providers, setProviders] = useState<string[] | null>(null);

  useEffect(() => {
    api<{ socialProviders: string[] }>('/config')
      .then((c) => setProviders(c.socialProviders))
      .catch((e) => {
        setProviders([]);
        setError(e.message);
      });
  }, []);

  useEffect(() => {
    if (user) window.location.hash = afterLoginTarget();
  }, [user]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);
    try {
      if (mode === 'signup') {
        const r = await authClient.signUp.email({ name: name.trim() || email.split('@')[0], email, password });
        if (r.error) setError(translate(r.error.message ?? r.error.statusText));
      } else if (mode === 'signin') {
        const r = await authClient.signIn.email({ email, password });
        if (r.error) setError(translate(r.error.message ?? r.error.statusText));
      } else {
        const r = await authClient.requestPasswordReset({ email, redirectTo: `${window.location.origin}/#/reset-password` });
        if (r.error) setError(translate(r.error.message ?? r.error.statusText));
        else setInfo('Se o e-mail existir, enviamos um link de redefinição. (Por enquanto o link aparece no log do servidor.)');
      }
    } catch (err) {
      setError(String(err));
    }
    setBusy(false);
  };

  const social = (provider: string) => authClient.signIn.social({ provider: provider as 'google', callbackURL: `${window.location.origin}/${afterLoginTarget()}` });

  const linkTo = (m: typeof mode, label: string) => (
    <Anchor
      component="button"
      type="button"
      size="sm"
      onClick={() => {
        setMode(m);
        setError('');
        setInfo('');
      }}
    >
      {label}
    </Anchor>
  );

  return (
    <AuthFrame
      title={mode === 'signup' ? 'Crie sua conta' : mode === 'forgot' ? 'Esqueceu a senha?' : 'Bem-vindo de volta'}
      description={mode === 'forgot' ? 'Mandamos um link para você criar uma senha nova.' : 'A conta guarda seus modpacks e permite votar e propor tags.'}
    >
      <Paper withBorder p="xl" shadow="xl" component="form" onSubmit={submit}>
        <Stack>
          {mode === 'signup' && <TextInput label="Nome" value={name} onChange={(e) => setName(e.currentTarget.value)} autoComplete="name" />}
          <TextInput label="E-mail" type="email" required value={email} onChange={(e) => setEmail(e.currentTarget.value)} autoComplete="email" />
          {mode !== 'forgot' && (
            <PasswordInput
              label="Senha"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.currentTarget.value)}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              description={mode === 'signup' ? 'Mínimo de 8 caracteres.' : undefined}
            />
          )}
          {error && (
            <Alert color="red" variant="light" p="xs">
              {error}
            </Alert>
          )}
          {info && (
            <Alert color="blue" variant="light" p="xs">
              {info}
            </Alert>
          )}
          <Button type="submit" loading={busy} fullWidth>
            {mode === 'signup' ? 'Criar conta' : mode === 'forgot' ? 'Enviar link' : 'Entrar'}
          </Button>
          <Group justify="space-between">
            {mode === 'signin' ? (
              <>
                {linkTo('signup', 'Criar conta')}
                {linkTo('forgot', 'Esqueci a senha')}
              </>
            ) : (
              linkTo('signin', '← Já tenho conta')
            )}
          </Group>

          {providers && providers.length > 0 && mode !== 'forgot' && (
            <>
              <Divider label="ou" labelPosition="center" />
              {providers.map((p) => (
                <Button key={p} type="button" variant="default" fullWidth onClick={() => social(p)}>
                  Continuar com {PROVIDER_LABEL[p] ?? p}
                </Button>
              ))}
            </>
          )}
        </Stack>
      </Paper>
    </AuthFrame>
  );
}

export function ResetPasswordPage() {
  const token = new URLSearchParams(window.location.search).get('token') ?? new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('token');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  return (
    <AuthFrame title="Nova senha" description="Escolha uma senha com pelo menos 8 caracteres.">
      <Paper
        withBorder
        p="xl"
        component="form"
        onSubmit={async (e: React.FormEvent) => {
          e.preventDefault();
          if (!token) return setMsg('Link inválido.');
          const r = await authClient.resetPassword({ newPassword: password, token });
          setMsg(r.error ? translate(r.error.message ?? '') : 'Senha alterada. Faça login.');
        }}
      >
        <Stack>
          <PasswordInput label="Nova senha" description="Mínimo de 8 caracteres." minLength={8} required value={password} onChange={(e) => setPassword(e.currentTarget.value)} autoComplete="new-password" />
          <Button type="submit">Salvar</Button>
          {msg && <Text size="sm">{msg}</Text>}
        </Stack>
      </Paper>
    </AuthFrame>
  );
}

function translate(msg: string) {
  const m = msg.toLowerCase();
  if (m.includes('invalid email or password')) return 'E-mail ou senha incorretos.';
  if (m.includes('already exists')) return 'Já existe uma conta com esse e-mail.';
  if (m.includes('password too short')) return 'Senha muito curta (mínimo 8 caracteres).';
  if (m.includes('invalid email')) return 'E-mail inválido.';
  return msg;
}

/** Moldura centralizada das telas de conta. */
function AuthFrame({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <Center mih="calc(100vh - 56px)" px="md" py="xl">
      <Box w="100%" maw={420}>
        <Stack align="center" gap={6} mb="lg">
          <BrandMark size={40} />
          <Title order={1} ta="center" mt="sm">
            {title}
          </Title>
          <Text c="dimmed" size="sm" ta="center">
            {description}
          </Text>
        </Stack>
        {children}
      </Box>
    </Center>
  );
}
