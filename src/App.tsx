import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionIcon, AppShell, Avatar, Badge, Box, Burger, Button, Group, Menu, NavLink, Stack, Text, UnstyledButton } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconCheck, IconChevronUp, IconLanguage, IconLogin2, IconLogout, IconMap2, IconPackages, IconSearch, IconTags } from '@tabler/icons-react';
import { go, useRoute } from './lib/router';
import { CatalogPage } from './pages/Catalog';
import { TagsPage } from './pages/Tags';
import { LoginPage, ResetPasswordPage } from './pages/Login';
import { authClient, goLogin, useCurrentUser } from './lib/auth';
import { resetCommunity } from './lib/community';
import { resetPacks, usePacks } from './lib/packs';
import { PackBuilderPage, PacksPage } from './pages/Packs';
import { RoadmapPage } from './pages/Roadmap';
import { JoinPage } from './pages/Join';
import { BrandMark } from './components/ui';
import { LANGUAGES, setLanguage, type Language } from './i18n';

const NAV = [
  {
    group: 'explore',
    items: [
      { path: 'catalog', icon: IconSearch },
      { path: 'tags', icon: IconTags },
    ],
  },
  { group: 'mine', items: [{ path: 'packs', icon: IconPackages }] },
  { group: 'project', items: [{ path: 'roadmap', icon: IconMap2 }] },
] as const;

export default function App() {
  const { t, i18n } = useTranslation();
  const [page = 'catalog', arg, sub] = useRoute();
  const { user, loading } = useCurrentUser();
  const [navOpen, nav] = useDisclosure(false);
  // "my" votes and packs change with the session: reload
  useEffect(() => {
    resetCommunity();
    resetPacks();
  }, [user?.id]);
  // the graph now lives inside the pack: old links (#/graph/pack:<id>) go there
  useEffect(() => {
    if (page === 'graph') go(arg?.startsWith('pack:') ? `packs/${arg.slice(5)}/graph` : 'packs');
  }, [page, arg]);
  // on phones, close the menu when navigating
  useEffect(() => nav.close(), [page, arg]); // eslint-disable-line react-hooks/exhaustive-deps
  const { packs } = usePacks();
  const counts: Record<string, number | undefined> = { packs: user ? packs?.length : undefined };

  return (
    <AppShell header={{ height: { base: 56, sm: 0 } }} navbar={{ width: 248, breakpoint: 'sm', collapsed: { mobile: !navOpen } }} padding={0} classNames={{ header: 'app-header' }}>
      <AppShell.Header hiddenFrom="sm" px="md">
        <Group h="100%" justify="space-between">
          <Group gap="sm">
            <Burger opened={navOpen} onClick={nav.toggle} size="sm" aria-label={t('nav.openMenu')} />
            <BrandMark size={22} />
            <Text fw={700}>{t('common.appName')}</Text>
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="md" className="app-navbar">
        <AppShell.Section visibleFrom="sm">
          <UnstyledButton component="a" href="#/catalog" px={6} pb="lg" pt={4} display="block">
            <Group gap={10} wrap="nowrap">
              <BrandMark />
              <Box>
                <Text fw={800} lh={1.1}>
                  {t('common.appName')}
                </Text>
                <Text size="xs" c="dimmed">
                  {t('common.tagline')}
                </Text>
              </Box>
            </Group>
          </UnstyledButton>
        </AppShell.Section>

        <AppShell.Section grow>
          <Stack gap="lg">
            {NAV.map((g) => (
              <Box key={g.group}>
                <Text size="xs" fw={700} c="dimmed" tt="uppercase" px={10} mb={6} style={{ letterSpacing: '.06em' }}>
                  {t(`nav.groups.${g.group}`)}
                </Text>
                <Stack gap={2}>
                  {g.items.map((n) => {
                    const Icon = n.icon;
                    return (
                      <NavLink
                        key={n.path}
                        href={`#/${n.path}`}
                        label={t(`nav.${n.path}`)}
                        active={page === n.path || (n.path === 'tags' && page === 'features')}
                        leftSection={<Icon size={18} stroke={1.7} />}
                        className="nav-item"
                        rightSection={
                          counts[n.path] !== undefined && (
                            <Badge size="sm" variant="default" circle>
                              {counts[n.path]}
                            </Badge>
                          )
                        }
                      />
                    );
                  })}
                </Stack>
              </Box>
            ))}
          </Stack>
        </AppShell.Section>

        <AppShell.Section>
          {loading ? null : user ? (
            <Menu position="top-start" width={220}>
              <Menu.Target>
                <UnstyledButton className="user-box" w="100%" p={8}>
                  <Group gap="sm" wrap="nowrap">
                    <Avatar size={34} color="grass" name={user.name} />
                    <Box style={{ minWidth: 0, flex: 1 }}>
                      <Text size="sm" fw={600} truncate>
                        {user.name}
                      </Text>
                      <Text size="xs" c="dimmed" truncate>
                        {user.role === 'admin' ? t('nav.roles.admin') : user.role === 'moderator' ? t('nav.roles.moderator') : user.email}
                      </Text>
                    </Box>
                    <ActionIcon component="span" variant="subtle" color="gray" size="sm">
                      <IconChevronUp size={14} />
                    </ActionIcon>
                  </Group>
                </UnstyledButton>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>{user.email}</Menu.Label>
                {Object.keys(LANGUAGES).length > 1 && (
                  <>
                    <Menu.Label>
                      <Group gap={4}>
                        <IconLanguage size={12} />
                        {t('common.language')}
                      </Group>
                    </Menu.Label>
                    {(Object.entries(LANGUAGES) as [Language, (typeof LANGUAGES)[Language]][]).map(([code, l]) => (
                      <Menu.Item key={code} onClick={() => setLanguage(code)} rightSection={i18n.language === code ? <IconCheck size={14} /> : null}>
                        {l.label}
                      </Menu.Item>
                    ))}
                    <Menu.Divider />
                  </>
                )}
                <Menu.Item leftSection={<IconLogout size={16} />} color="red" onClick={() => authClient.signOut()}>
                  {t('nav.signOut')}
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          ) : (
            <Box className="login-box" p="md">
              <Text size="sm" fw={600}>
                {t('nav.signInTitle')}
              </Text>
              <Text size="xs" c="dimmed" mb="sm">
                {t('nav.signInHint')}
              </Text>
              <Button fullWidth leftSection={<IconLogin2 size={16} />} onClick={goLogin}>
                {t('nav.signIn')}
              </Button>
            </Box>
          )}
        </AppShell.Section>
      </AppShell.Navbar>

      <AppShell.Main className="app-main">
        {page === 'catalog' && <CatalogPage openId={arg} />}
        {(page === 'tags' || page === 'features') && <TagsPage arg={page === 'tags' ? arg : undefined} />}
        {page === 'login' && <LoginPage />}
        {page === 'reset-password' && <ResetPasswordPage />}
        {page === 'packs' && (arg ? <PackBuilderPage packId={arg} view={sub === 'graph' || sub === 'versions' ? sub : 'list'} /> : <PacksPage />)}
        {page === 'roadmap' && <RoadmapPage />}
        {page === 'join' && arg && <JoinPage token={arg} />}
      </AppShell.Main>
    </AppShell>
  );
}
