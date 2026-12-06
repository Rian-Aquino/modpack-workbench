import { useTranslation } from 'react-i18next';
import { Card, Group, Progress, SimpleGrid, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import { IconCheck } from '@tabler/icons-react';
import roadmap from '../../ROADMAP.md?raw';
import { Page, PageHeader } from '../components/ui';

/** Minimal ROADMAP.md renderer (headings and task lists). */
export function RoadmapPage() {
  const { t } = useTranslation();
  const sections: { title: string; items: { done: boolean; text: string }[] }[] = [];
  for (const line of roadmap.split('\n')) {
    const h = line.match(/^##\s+(.*)/);
    if (h) sections.push({ title: h[1], items: [] });
    const it = line.match(/^- \[( |x)\]\s+(.*)/);
    if (it && sections.length) sections[sections.length - 1].items.push({ done: it[1] === 'x', text: it[2] });
  }
  return (
    <Page>
      <PageHeader title={t('pages.roadmap.title')} description={t('pages.roadmap.description')} />
      <SimpleGrid cols={{ base: 1, md: 2 }}>
        {sections.map((s) => (
          <Card key={s.title}>
            <Group justify="space-between" mb={6}>
              <Title order={2}>{s.title}</Title>
              <Text size="xs" c="dimmed">
                {s.items.filter((i) => i.done).length}/{s.items.length}
              </Text>
            </Group>
            <Progress value={s.items.length ? (s.items.filter((i) => i.done).length / s.items.length) * 100 : 0} size="sm" mb="md" />
            <Stack gap={4}>
              {s.items.map((i) => (
                <Group key={i.text} gap={8} wrap="nowrap" align="flex-start">
                  <ThemeIcon size={18} radius="xl" variant={i.done ? 'light' : 'default'} color={i.done ? 'grass' : 'gray'} mt={1}>
                    {i.done ? <IconCheck size={12} /> : null}
                  </ThemeIcon>
                  <Text size="sm" c={i.done ? undefined : 'dimmed'}>
                    {i.text}
                  </Text>
                </Group>
              ))}
            </Stack>
          </Card>
        ))}
      </SimpleGrid>
    </Page>
  );
}
