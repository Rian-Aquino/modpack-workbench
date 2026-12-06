import { useTranslation } from 'react-i18next';
import { ModBrowser } from '../components/ModBrowser';
import { ModDrawer } from '../components/ModDrawer';
import { Page, PageHeader } from '../components/ui';
import { go } from '../lib/router';

/** Catalog = mod search. Mods enter the server as they are searched and used. */
export function CatalogPage({ openId }: { openId?: string }) {
  const { t } = useTranslation();
  return (
    <Page>
      <PageHeader title={t('pages.catalog.title')} description={t('pages.catalog.description')} />
      <ModBrowser onOpen={(id) => go(`catalog/${id}`)} />
      <ModDrawer modId={openId} onClose={() => go('catalog')} onOpen={(id) => go(`catalog/${id}`)} />
    </Page>
  );
}
