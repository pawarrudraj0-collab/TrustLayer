import { CONTRACT_VERSION } from '@trustlayer/shared-types';

export const WEB_CONTRACT_VERSION = CONTRACT_VERSION;
export { mountTrustLayerApp } from './app/mountWebApp.js';
export {
  renderInvestigationWorkspaceHtml,
  type WorkspaceMode,
  type WorkspaceViewState,
} from './views/renderInvestigationWorkspace.js';
