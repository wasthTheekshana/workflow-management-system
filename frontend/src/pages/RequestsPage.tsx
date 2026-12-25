import { t } from '../i18n';
import { RequestList } from '../components/requests/RequestList';

export function RequestsPage() {
  return <RequestList title={t('Find requests')} description={t('Requests you sent, acted on, or that wait for you or your team.')} />;
}
