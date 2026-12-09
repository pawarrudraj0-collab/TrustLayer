import { createTrustLayerApiClient } from '@trustlayer/api-client';
import type { Modality } from '@trustlayer/shared-types';
import type { WebAuthController } from '../auth/supabaseAuth.js';
import {
  renderInvestigationWorkspaceHtml,
  type WorkspaceMode,
  type WorkspaceViewState,
} from '../views/renderInvestigationWorkspace.js';

export function detectModalityFromMime(mimeType: string): Modality {
  const mime = mimeType.toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  if (mime === 'application/pdf') return 'document';
  return 'text';
}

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
    auditEvents: [],
    timeline: [],
    findingFilterClass: 'ALL',
    findingFilterModality: 'ALL',
    assessment: null,
    accountExternalConsent: false,
    filterQuery: '',
    filterStatus: '',
    userEmail: null,
    isAuthenticated: false,
    authConfigured: authController?.isConfigured() ?? false,
    workspaceMode: 'everyday',
    proUnlocked: false,
    showProModal: false,
    authNotice: null,
  };

  function clearSignedInData() {
    state.isAuthenticated = false;
    state.userEmail = null;
    state.investigations = [];
    state.selectedInvestigation = null;
    state.evidenceItems = [];
    state.findings = [];
    state.entities = [];
    state.relationships = [];
    state.auditEvents = [];
    state.timeline = [];
    state.assessment = null;
  }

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
      audit,
      timelineRes,
    ] = await Promise.all([
      client.getInvestigation(investigationId),
      client.getFindings(investigationId),
      client.getInvestigationGraph(investigationId),
      client.getAuditEvents(investigationId),
      client.getTimeline(investigationId),
    ]);
    state.selectedInvestigation = investigation;
    state.evidenceItems = evidenceItems;
    state.findings = findings;
    state.entities = graph.entities;
    state.relationships = graph.relationships;
    state.auditEvents = audit.auditEvents;
    state.timeline = timelineRes.events;
    state.assessment = assessment;
  }

  async function reloadAll() {
    const token = await getAccessToken();
    if (!token) {
      clearSignedInData();
      render();
      return;
    }

    state.isAuthenticated = true;
    state.authNotice = null;
    if (authController) {
      state.userEmail = await authController.getUserEmail();
    }

    const { investigations } = await client.listInvestigations({
      ...(state.filterQuery ? { q: state.filterQuery } : {}),
      ...(state.filterStatus
        ? {
            status: state.filterStatus as
              | 'open'
              | 'active'
              | 'processing'
              | 'completed'
              | 'archived',
          }
        : {}),
    });
    state.investigations = investigations;
    if (
      state.selectedInvestigation &&
      investigations.some((i) => i.id === state.selectedInvestigation?.id)
    ) {
      await refreshSelected(state.selectedInvestigation.id);
    } else if (investigations[0]) {
      await refreshSelected(investigations[0].id);
    } else {
      state.selectedInvestigation = null;
      state.evidenceItems = [];
      state.findings = [];
      state.entities = [];
      state.relationships = [];
      state.auditEvents = [];
      state.timeline = [];
      state.assessment = null;
    }
    render();
  }

  async function uploadFileToSelected(file: File, rawModality: string) {
    if (!state.selectedInvestigation) return;

    const modality =
      rawModality === 'auto'
        ? detectModalityFromMime(file.type)
        : (rawModality as Modality);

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

    state.statusMessage = `Uploaded ${file.name} — click Analyze Media to inspect clues`;
    await refreshSelected(state.selectedInvestigation.id);
    render();
  }

  function bindAuthEvents() {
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
        state.statusMessage = 'Signed in cleanly';
        await reloadAll();
      });
    });

    rootElement
      .querySelector<HTMLButtonElement>('button[data-action="auth-signup"]')
      ?.addEventListener('click', () => {
        void runSafely(async () => {
          if (!authController || !authForm) return;
          const formData = new FormData(authForm);
          const email = String(formData.get('email') ?? '').trim();
          const password = String(formData.get('password') ?? '');
          const result = await authController.signUp(email, password);
          state.authNotice = {
            tone: result.confirmationRequired ? 'warning' : 'info',
            text: result.message,
          };
          delete state.statusMessage;
          if (!result.confirmationRequired) {
            await reloadAll();
          } else {
            render();
          }
        });
      });

    rootElement
      .querySelector<HTMLButtonElement>('button[data-action="auth-google"]')
      ?.addEventListener('click', () => {
        void runSafely(async () => {
          if (!authController) return;
          await authController.signInWithGoogle();
        });
      });

    rootElement
      .querySelector<HTMLButtonElement>('button[data-action="sign-out"]')
      ?.addEventListener('click', () => {
        void runSafely(async () => {
          if (!authController) return;
          await authController.signOut();
          state.statusMessage = 'Signed out cleanly';
          await reloadAll();
        });
      });
  }

  function bindModeAndProEvents() {
    rootElement
      .querySelectorAll<HTMLButtonElement>('button[data-action="switch-mode"]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextMode = btn.dataset['mode'] === 'pro' ? 'pro' : 'everyday';
          state.workspaceMode = nextMode as WorkspaceMode;
          render();
        });
      });

    rootElement
      .querySelector<HTMLButtonElement>('button[data-action="open-pro-modal"]')
      ?.addEventListener('click', () => {
        state.showProModal = true;
        render();
      });

    rootElement
      .querySelector<HTMLButtonElement>('button[data-action="close-pro-modal"]')
      ?.addEventListener('click', () => {
        state.showProModal = false;
        render();
      });

    rootElement
      .querySelector<HTMLButtonElement>(
        'button[data-action="toggle-pro-unlock"]',
      )
      ?.addEventListener('click', () => {
        state.proUnlocked = !state.proUnlocked;
        if (state.proUnlocked) {
          state.workspaceMode = 'pro';
          state.statusMessage =
            'Pro Recruiter & Vendor Audit tools unlocked for preview';
        } else {
          state.statusMessage = 'Pro preview locked';
        }
        state.showProModal = false;
        render();
      });
  }

  function bindEvents() {
    bindAuthEvents();
    bindModeAndProEvents();

    rootElement
      .querySelector<HTMLInputElement>(
        'input[data-action="toggle-account-consent"]',
      )
      ?.addEventListener('change', (event) => {
        const checked = (event.target as HTMLInputElement).checked;
        void runSafely(async () => {
          await client.updateAccountConsent({
            consent: {
              allowExternalInference: checked,
              allowThirdPartyProviders: false,
              allowDerivedArtifactRetention: false,
            },
            disclosureVersion: '1.0.0',
          });
          state.accountExternalConsent = checked;
          state.statusMessage = `Account external inference ${checked ? 'enabled' : 'disabled'}`;
          render();
        });
      });

    const filterForm = rootElement.querySelector<HTMLFormElement>(
      'form[data-form="filter-investigations"]',
    );
    filterForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      void runSafely(async () => {
        const formData = new FormData(filterForm);
        state.filterQuery = String(formData.get('q') ?? '').trim();
        state.filterStatus = String(formData.get('status') ?? '').trim();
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
        state.statusMessage = `Check "${investigation.title}" started (${investigation.caseCode})`;
        await reloadAll();
      });
    });

    const editForm = rootElement.querySelector<HTMLFormElement>(
      'form[data-form="edit-investigation"]',
    );
    editForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      void runSafely(async () => {
        if (!state.selectedInvestigation) return;
        const formData = new FormData(editForm);
        const title = String(formData.get('title') ?? '').trim();
        const status = String(formData.get('status') ?? 'active') as
          | 'active'
          | 'archived';
        const ext = formData.get('externalInferenceEnabled') === 'on';
        await client.updateInvestigation(state.selectedInvestigation.id, {
          ...(title ? { title } : {}),
          status,
          externalInferenceEnabled: ext,
        });
        state.statusMessage = 'Check settings saved';
        await reloadAll();
      });
    });

    rootElement
      .querySelector<HTMLButtonElement>(
        'button[data-action="delete-investigation"]',
      )
      ?.addEventListener('click', () => {
        void runSafely(async () => {
          if (!state.selectedInvestigation) return;
          const id = state.selectedInvestigation.id;
          await client.deleteInvestigation(id);
          state.selectedInvestigation = null;
          state.statusMessage = 'Check deleted';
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
    uploadForm?.addEventListener('dragover', (e) => {
      e.preventDefault();
      uploadForm.classList.add('is-dragover');
    });
    uploadForm?.addEventListener('dragleave', () => {
      uploadForm.classList.remove('is-dragover');
    });
    uploadForm?.addEventListener('drop', (e) => {
      e.preventDefault();
      uploadForm.classList.remove('is-dragover');
      const droppedFile = e.dataTransfer?.files?.[0];
      if (!droppedFile) return;
      const modalitySelect = uploadForm.querySelector<HTMLSelectElement>(
        'select[name="modality"]',
      );
      void runSafely(() =>
        uploadFileToSelected(droppedFile, modalitySelect?.value ?? 'auto'),
      );
    });
    uploadForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      const formData = new FormData(uploadForm);
      const rawModality = String(formData.get('modality') ?? 'auto');
      const fileInput = uploadForm.querySelector<HTMLInputElement>(
        'input[name="file"]',
      );
      const file = fileInput?.files?.[0];
      if (!file) return;
      void runSafely(() => uploadFileToSelected(file, rawModality));
    });

    rootElement
      .querySelectorAll<HTMLButtonElement>('button[data-action="delete-evidence"]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const evId = btn.dataset['id'];
          if (!evId || !state.selectedInvestigation) return;
          const invId = state.selectedInvestigation.id;
          void runSafely(async () => {
            await client.deleteEvidence(evId);
            state.statusMessage = 'File removed';
            await refreshSelected(invId);
            render();
          });
        });
      });

    rootElement
      .querySelector<HTMLButtonElement>('button[data-action="trigger-analysis"]')
      ?.addEventListener('click', () => {
        void runSafely(async () => {
          if (!state.selectedInvestigation) return;
          await client.triggerAnalysis(state.selectedInvestigation.id);
          state.statusMessage = 'Media analysis complete — review clues below';
          await refreshSelected(state.selectedInvestigation.id);
          render();
        });
      });

    rootElement
      .querySelector<HTMLButtonElement>(
        'button[data-action="trigger-correlation"]',
      )
      ?.addEventListener('click', () => {
        void runSafely(async () => {
          if (!state.selectedInvestigation) return;
          await client.correlateInvestigation(state.selectedInvestigation.id);
          state.statusMessage = 'Cross-file correlation updated';
          await refreshSelected(state.selectedInvestigation.id);
          render();
        });
      });

    rootElement
      .querySelectorAll<HTMLButtonElement>(
        'button[data-action="filter-finding-class"]',
      )
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          state.findingFilterClass = btn.dataset['value'] ?? 'ALL';
          render();
        });
      });

    rootElement
      .querySelectorAll<HTMLButtonElement>(
        'button[data-action="filter-finding-modality"]',
      )
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          state.findingFilterModality = btn.dataset['value'] ?? 'ALL';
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
            state.statusMessage = `Exported ${format.toUpperCase()} audit report`;
            render();
          });
        });
      });
  }

  authController?.onAuthChange(() => {
    void runSafely(reloadAll);
  });

  void runSafely(reloadAll);
  return { reloadAll };
}
