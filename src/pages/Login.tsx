import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '../i18n';
import { Alert, Anchor, Box, Button, Center, Divider, Group, Paper, PasswordInput, Stack, Text, TextInput, Title } from '@mantine/core';
import type { ReactNode } from 'react';
import { BrandMark } from '../components/ui';
import { authClient, afterLoginTarget, useCurrentUser } from '../lib/auth';
import { api } from '../lib/api';

/** Social provider labels. For a new provider: enable it on the server (server/src/auth.ts + .env) and add it here. */
const PROVIDER_LABEL: Record<string, string> = {
  google: 'Google',
  discord: 'Discord',
  github: 'GitHub',
  microsoft: 'Microsoft',
};

export function LoginPage() {
  const { t } = useTranslation();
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
        else setInfo(t('pages.login.resetSent'));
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
      title={mode === 'signup' ? t('pages.login.titleSignup') : mode === 'forgot' ? t('pages.login.titleForgot') : t('pages.login.titleSignin')}
      description={mode === 'forgot' ? t('pages.login.descForgot') : t('pages.login.desc')}
    >
      <Paper withBorder p="xl" shadow="xl" component="form" onSubmit={submit}>
        <Stack>
          {mode === 'signup' && <TextInput label={t('pages.login.name')} value={name} onChange={(e) => setName(e.currentTarget.value)} autoComplete="name" />}
          <TextInput label={t('pages.login.email')} type="email" required value={email} onChange={(e) => setEmail(e.currentTarget.value)} autoComplete="email" />
          {mode !== 'forgot' && (
            <PasswordInput
              label={t('pages.login.password')}
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.currentTarget.value)}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              description={mode === 'signup' ? t('pages.login.passwordHint') : undefined}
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
            {mode === 'signup' ? t('pages.login.createAccount') : mode === 'forgot' ? t('pages.login.sendLink') : t('pages.login.signIn')}
          </Button>
          <Group justify="space-between">
            {mode === 'signin' ? (
              <>
                {linkTo('signup', t('pages.login.createAccount'))}
                {linkTo('forgot', t('pages.login.forgot'))}
              </>
            ) : (
              linkTo('signin', t('pages.login.haveAccount'))
            )}
          </Group>

          {providers && providers.length > 0 && mode !== 'forgot' && (
            <>
              <Divider label={t('pages.login.or')} labelPosition="center" />
              {providers.map((p) => (
                <Button key={p} type="button" variant="default" fullWidth onClick={() => social(p)}>
                  {t('pages.login.continueWith', { provider: PROVIDER_LABEL[p] ?? p })}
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
  const { t } = useTranslation();
  const token = new URLSearchParams(window.location.search).get('token') ?? new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('token');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  return (
    <AuthFrame title={t('pages.login.newPasswordTitle')} description={t('pages.login.newPasswordDesc')}>
      <Paper
        withBorder
        p="xl"
        component="form"
        onSubmit={async (e: React.FormEvent) => {
          e.preventDefault();
          if (!token) return setMsg(t('pages.login.invalidLink'));
          const r = await authClient.resetPassword({ newPassword: password, token });
          setMsg(r.error ? translate(r.error.message ?? '') : t('pages.login.passwordChanged'));
        }}
      >
        <Stack>
          <PasswordInput
            label={t('pages.login.newPassword')}
            description={t('pages.login.passwordHint')}
            minLength={8}
            required
            value={password}
            onChange={(e) => setPassword(e.currentTarget.value)}
            autoComplete="new-password"
          />
          <Button type="submit">{t('common.save')}</Button>
          {msg && <Text size="sm">{msg}</Text>}
        </Stack>
      </Paper>
    </AuthFrame>
  );
}

/** Better Auth answers in English; map the common errors to our own (translatable) wording. */
function translate(msg: string) {
  const m = msg.toLowerCase();
  if (m.includes('invalid email or password')) return i18n.t('pages.login.errors.wrongCredentials');
  if (m.includes('already exists')) return i18n.t('pages.login.errors.exists');
  if (m.includes('password too short')) return i18n.t('pages.login.errors.tooShort');
  if (m.includes('invalid email')) return i18n.t('pages.login.errors.invalidEmail');
  return msg;
}

/** Centered frame for the account screens. */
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
