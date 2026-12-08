import { createTrustLayerApiClient } from '@trustlayer/api-client';
import type { Modality } from '@trustlayer/shared-types';
import type { WebAuthController } from '../auth/supabaseAuth.js';
import {
  renderInvestigationWorkspaceHtml,
  type WorkspaceViewState,
} from '../views/renderInvestigationWorkspace.js';

export function mountTrustLayerApp(
  rootElement: HTMLElement,
  apiBaseUrl: string,
  getAccessToken: () => string | null | Promise<string | null>,
  authController?: WebAuthController,
) {
  const client = createTrustLayerApiClient({
    baseUrl: apiBaseUrl,
    getAccessToken,
  });

  const state: WorkspaceViewState = {
    investigations: [],
    selectedInvestigation: null,
    evidenceItems: [],
    findings: [],
    entities: [],
    relationships: [],
    assessment: null,
    userEmail: null,
    authConfigured: authController?.isConfigured() ?? false,
  };

  function render() {
    rootElement.innerHTML = renderInvestigationWorkspaceHtml(state);
    bindEvents();
  }

  async function runSafely(action: () => Promise<void>) {
    try {
      await action();
    } catch (err) {
      state.statusMessage =
        err instanceof Error ? err.message : 'Request failed';
      render();
    }
  }

  async function refreshSelected(investigationId: string) {
    const [
      { investigation },
      { evidenceItems, findings, assessment },
      graph,
    ] = await Promise.all([
      client.getInvestigation(investigationId),
      client.getFindings(investigationId),
      client.getInvestigationGraph(investigationId),
    ]);
    state.selectedInvestigation = investigation;
    state.evidenceItems = evidenceItems;
    state.findings = findings;
    state.entities = graph.entities;
    state.relationships = graph.relationships;
    state.assessment = assessment;
  }

  async function reloadAll() {
    if (authController) {
      state.userEmail = await authController.getUserEmail();
      const token = await getAccessToken();
      if (!token) {
        state.investigations = [];
        state.selectedInvestigation = null;
        render();
        return;
      }
    }
    const { investigations } = await client.listInvestigations();
    state.investigations = investigations;
    if (state.selectedInvestigation) {
      await refreshSelected(state.selectedInvestigation.id);
    } else if (investigations[0]) {
      await refreshSelected(investigations[0].id);
    }
    render();
  }

  function bindEvents() {
    const authForm = rootElement.querySelector<HTMLFormElement>(
      'form[data-form="auth-login"]',
    );
    authForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      void runSafely(async () => {
        if (!authController) return;
        const formData = new FormData(authForm);
        const email = String(formData.get('email') ?? '').trim();
        const password = String(formData.get('password') ?? '');
        await authController.signIn(email, password);
        state.statusMessage = 'Signed in';
        await reloadAll();
      });
    });

    const signUpBtn = rootElement.querySelector<HTMLButtonElement>(
      'button[data-action="auth-signup"]',
    );
    signUpBtn?.addEventListener('click', () => {
      void runSafely(async () => {
        if (!authController || !authForm) return;
        const formData = new FormData(authForm);
        const email = String(formData.get('email') ?? '').trim();
        const password = String(formData.get('password') ?? '');
        await authController.signUp(email, password);
        state.statusMessage = 'Sign-up submitted; check email if confirmation is enabled';
        render();
      });
    });

    const signOutBtn = rootElement.querySelector<HTMLButtonElement>(
      'button[data-action="sign-out"]',
    );
    signOutBtn?.addEventListener('click', () => {
      void runSafely(async () => {
        if (!authController) return;
        await authController.signOut();
        state.statusMessage = 'Signed out';
        await reloadAll();
      });
    });

    const createForm = rootElement.querySelector<HTMLFormElement>(
      'form[data-form="create-investigation"]',
    );
    createForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      void runSafely(async () => {
        const formData = new FormData(createForm);
        const title = String(formData.get('title') ?? '').trim();
        const description = String(formData.get('description') ?? '').trim();
        if (!title) return;

        const { investigation } = await client.createInvestigation({
          title,
          ...(description ? { description } : {}),
          externalInferenceConsent: {
            allowExternalInference: false,
            allowThirdPartyProviders: false,
            allowDerivedArtifactRetention: false,
          },
        });
        state.selectedInvestigation = investigation;
        state.statusMessage = `Created ${investigation.caseCode}`;
        await reloadAll();
      });
    });

    rootElement
      .querySelectorAll<HTMLButtonElement>(
        'button[data-action="select-investigation"]',
      )
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset['id'];
          if (!id) return;
          void runSafely(async () => {
            await refreshSelected(id);
            render();
          });
        });
      });

    const uploadForm = rootElement.querySelector<HTMLFormElement>(
      'form[data-form="upload-evidence"]',
    );
    uploadForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      void runSafely(async () => {
        if (!state.selectedInvestigation) return;
        const formData = new FormData(uploadForm);
        const modality = String(formData.get('modality') ?? 'image') as Modality;
        const fileInput = uploadForm.querySelector<HTMLInputElement>(
          'input[name="file"]',
        );
        const file = fileInput?.files?.[0];
        if (!file) return;

        const uploadMeta = await client.requestUploadUrl({
          investigationId: state.selectedInvestigation.id,
          modality,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          byteSize: file.size,
        });

        const uploadRes = await fetch(uploadMeta.signedUploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': file.type || 'application/octet-stream' },
          body: file,
        });
        if (!uploadRes.ok) {
          throw new Error(`Signed upload failed (${uploadRes.status})`);
        }

        await client.completeUpload(uploadMeta.evidenceId, {
          investigationId: state.selectedInvestigation.id,
          storageKey: uploadMeta.storageKey,
          byteSize: file.size,
        });

        state.statusMessage = `Uploaded ${file.name}`;
        await refreshSelected(state.selectedInvestigation.id);
        render();
      });
    });

    const analyzeBtn = rootElement.querySelector<HTMLButtonElement>(
      'button[data-action="trigger-analysis"]',
    );
    analyzeBtn?.addEventListener('click', () => {
      void runSafely(async () => {
        if (!state.selectedInvestigation) return;
        await client.triggerAnalysis(state.selectedInvestigation.id);
        state.statusMessage = 'Analysis completed';
        await refreshSelected(state.selectedInvestigation.id);
        render();
      });
    });

    const correlateBtn = rootElement.querySelector<HTMLButtonElement>(
      'button[data-action="trigger-correlation"]',
    );
    correlateBtn?.addEventListener('click', () => {
      void runSafely(async () => {
        if (!state.selectedInvestigation) return;
        await client.correlateInvestigation(state.selectedInvestigation.id);
        state.statusMessage = 'Correlation updated';
        await refreshSelected(state.selectedInvestigation.id);
        render();
      });
    });

    rootElement
      .querySelectorAll<HTMLButtonElement>('button[data-action="export-report"]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          void runSafely(async () => {
            if (!state.selectedInvestigation) return;
            const format = btn.dataset['format'] === 'pdf' ? 'pdf' : 'json';
            const { report } = await client.generateReport(
              state.selectedInvestigation.id,
              format,
            );
            const blob = await client.downloadReport(report.id);
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = `trustlayer-${state.selectedInvestigation.caseCode}.${format}`;
            anchor.click();
            URL.revokeObjectURL(url);
            state.statusMessage = `Exported ${format.toUpperCase()} report`;
            render();
          });
        });
      });
  }

  void runSafely(reloadAll);
  return { reloadAll };
}
