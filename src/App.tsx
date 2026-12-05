import { useEffect } from 'react';
import { ActionIcon, AppShell, Avatar, Badge, Box, Burger, Button, Group, Menu, NavLink, Stack, Text, UnstyledButton } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconChevronUp, IconLogin2, IconLogout, IconMap2, IconPackages, IconSearch, IconTags } from '@tabler/icons-react';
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

const NAV = [
  {
    group: 'Explorar',
    items: [
      { path: 'catalog', label: 'Catálogo', hint: 'Buscar mods', icon: IconSearch },
      { path: 'tags', label: 'Tags', hint: 'Taxonomia da comunidade', icon: IconTags },
    ],
  },
  { group: 'Meu espaço', items: [{ path: 'packs', label: 'Modpacks', hint: 'Montar e exportar', icon: IconPackages }] },
  { group: 'Projeto', items: [{ path: 'roadmap', label: 'Roadmap', hint: 'O que vem por aí', icon: IconMap2 }] },
];

export default function App() {
  const [page = 'catalog', arg, sub] = useRoute();
  const { user, loading } = useCurrentUser();
  const [navOpen, nav] = useDisclosure(false);
  // votos "meus" e packs mudam com a sessão: recarrega
  useEffect(() => {
    resetCommunity();
    resetPacks();
  }, [user?.id]);
  // o grafo agora fica dentro do pack: links antigos (#/graph/pack:<id>) vão para lá
  useEffect(() => {
    if (page === 'graph') go(arg?.startsWith('pack:') ? `packs/${arg.slice(5)}/graph` : 'packs');
  }, [page, arg]);
  // no celular, fecha o menu ao navegar
  useEffect(() => nav.close(), [page, arg]); // eslint-disable-line react-hooks/exhaustive-deps
  const { packs } = usePacks();
  const counts: Record<string, number | undefined> = { packs: user ? packs?.length : undefined };

  return (
    <AppShell header={{ height: { base: 56, sm: 0 } }} navbar={{ width: 248, breakpoint: 'sm', collapsed: { mobile: !navOpen } }} padding={0} classNames={{ header: 'app-header' }}>
      <AppShell.Header hiddenFrom="sm" px="md">
        <Group h="100%" justify="space-between">
          <Group gap="sm">
            <Burger opened={navOpen} onClick={nav.toggle} size="sm" aria-label="Abrir menu" />
            <BrandMark size={22} />
            <Text fw={700}>Modpack Workbench</Text>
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
                  Modpack Workbench
                </Text>
                <Text size="xs" c="dimmed">
                  monte seus modpacks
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
                  {g.group}
                </Text>
                <Stack gap={2}>
                  {g.items.map((n) => {
                    const Icon = n.icon;
                    return (
                      <NavLink
                        key={n.path}
                        href={`#/${n.path}`}
                        label={n.label}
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
                        {user.role === 'admin' ? 'Administrador' : user.role === 'moderator' ? 'Moderador' : user.email}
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
                <Menu.Item leftSection={<IconLogout size={16} />} color="red" onClick={() => authClient.signOut()}>
                  Sair
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          ) : (
            <Box className="login-box" p="md">
              <Text size="sm" fw={600}>
                Entre na sua conta
              </Text>
              <Text size="xs" c="dimmed" mb="sm">
                Para montar packs e votar nas tags.
              </Text>
              <Button fullWidth leftSection={<IconLogin2 size={16} />} onClick={goLogin}>
                Entrar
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
