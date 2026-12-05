import { ModBrowser } from '../components/ModBrowser';
import { ModDrawer } from '../components/ModDrawer';
import { Page, PageHeader } from '../components/ui';
import { go } from '../lib/router';

/** Catálogo = busca de mods. Os mods entram no servidor conforme são buscados e usados. */
export function CatalogPage({ openId }: { openId?: string }) {
  return (
    <Page>
      <PageHeader title="Catálogo" description="Busque mods no Modrinth ou no CurseForge. As tags vêm da comunidade — abra um mod para votar ou adicionar tags." />
      <ModBrowser onOpen={(id) => go(`catalog/${id}`)} />
      <ModDrawer modId={openId} onClose={() => go('catalog')} onOpen={(id) => go(`catalog/${id}`)} />
    </Page>
  );
}
