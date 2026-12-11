import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  Upload,
  Play,
  Sparkles,
  Globe,
  User as UserIcon,
  Share2,
  HelpCircle,
  MessageSquare,
  Loader2,
  WifiOff,
} from 'lucide-react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  DEFAULT_CLIP_STYLE,
  EXPORT_QUALITY_PRESETS,
  getAspectDimensions,
  type AspectRatioKey,
  type AutoEditOptions,
  type CapturedStill,
  type ClipStyleSettings,
  type ExportFormatKey,
  type ExportFps,
  type ExportQualityKey,
  type MusicTrackMeta,
  type PlatformTarget,
  type VideoClip,
  type VideoSourceMeta,
} from './types';
import {
  captureBestFramesForClips,
  drawClipFrameToCanvas,
  exportClipAsVideo,
  exportClipAudioLocally,
  extractFilmstripThumbnails,
  formatTimecode,
  generateSampleStudioVideo,
  generateSrtContent,
} from './utils/videoEngine';
import { detectLocalHighlightClips } from './utils/localClipEngine';
import {
  SUPPORTED_LANGUAGES,
  getAiLanguageName,
  getLanguageMeta,
  getTranslations,
} from './i18n/translations';
import {
  auth,
  fetchUserProfile,
  updateAccountPreferences,
  type UserAccountProfile,
} from './firebase';
import { CutPulseLogo } from './components/CutPulseLogo';
import { StudioIntake } from './components/StudioIntake';
import { ClipsSidebar } from './components/ClipsSidebar';
import { VideoTimeline } from './components/VideoTimeline';
import { InspectorPanel } from './components/InspectorPanel';
import { PublishingKitView } from './components/PublishingKitView';
import { CapturedStillsView } from './components/CapturedStillsView';
import { ClipsGalleryView } from './components/ClipsGalleryView';
import {
  ExportManagerModal,
  type ActiveExportJob,
  type BatchExportClipItem,
} from './components/ExportManagerModal';
import { AccountModal } from './components/AccountModal';
import { AuthGate } from './components/AuthGate';
import { LegalCompliancePages, type LegalRoute } from './components/LegalCompliancePages';
import { FeedbackModal } from './components/FeedbackModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { MobileBottomNav } from './components/MobileBottomNav';
import { detectInstalledAppMode } from './hooks/usePWAInstall';
import {
  OnboardingTour,
  isOnboardingCompleted,
  markOnboardingCompleted,
} from './components/OnboardingTour';
import { MAX_CLIPS_PER_BATCH, shareCutPulseApp } from './utils/guardrails';
import {
  evaluateClientDeveloperAccess,
  verifyDeveloperStatusOnServer,
} from './utils/admin';
import studioPreviewImg from './assets/images/studio_preview_frame_1796163012233.jpg';

type WorkspaceView = 'studio' | 'clips' | 'publishing' | 'stills';

const VIDEO_EXT_REGEX = /\.(mp4|webm|mov|m4v|mkv|ogv|mpeg|mpg|3gp)$/i;
const AUDIO_EXT_REGEX = /\.(mp3|wav|m4a|aac|ogg|weba|flac)$/i;
const MAX_HISTORY = 25;
const GUEST_ACCESS_KEY = 'cutpulse_guest_studio_v1';

function getLegalRoute(pathname: string): LegalRoute | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/privacy') return '/privacy';
  if (clean === '/terms') return '/terms';
  if (clean === '/delete-account') return '/delete-account';
  return null;
}

export default function App() {
  // Client-side routing for Google Play compliance pages (/privacy, /terms, /delete-account)
  const [pathname, setPathname] = useState<string>(() => window.location.pathname || '/');
  const [isNativeApp] = useState<boolean>(() => detectInstalledAppMode());
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [guestAccess, setGuestAccess] = useState<boolean>(() => {
    try {
      return localStorage.getItem(GUEST_ACCESS_KEY) === '1' || detectInstalledAppMode();
    } catch {
      return detectInstalledAppMode();
    }
  });

  // Firebase Account-Only Auth state (NEVER stores uploaded or exported videos)
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [accountProfile, setAccountProfile] = useState<UserAccountProfile | null>(null);
  const [authClaims, setAuthClaims] = useState<Record<string, unknown> | null>(null);
  const [serverDeveloperAccess, setServerDeveloperAccess] = useState<boolean | null>(null);
  const [authResolved, setAuthResolved] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);

  const [view, setView] = useState<WorkspaceView>('studio');
  const [videoSource, setVideoSource] = useState<VideoSourceMeta | null>(null);
  const [musicTrack, setMusicTrack] = useState<MusicTrackMeta | null>(null);
  const [filmstrip, setFilmstrip] = useState<string[]>([]);
  const [clips, setClips] = useState<VideoClip[]>([]);
  const [pastClips, setPastClips] = useState<VideoClip[][]>([]);
  const [futureClips, setFutureClips] = useState<VideoClip[][]>([]);
  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [stills, setStills] = useState<CapturedStill[]>([]);

  // Language & Clip Setup Controls
  const [languageCode, setLanguageCode] = useState('en');
  const [customLanguage, setCustomLanguage] = useState('');
  const [focusPrompt, setFocusPrompt] = useState('');
  const [selectedPlatforms, setSelectedPlatforms] = useState<PlatformTarget[]>([
    'tiktok',
    'instagram',
    'youtube',
    'blog',
  ]);
  const [clipCount, setClipCount] = useState(4);
  const [minClipDuration, setMinClipDuration] = useState(10);
  const [maxClipDuration, setMaxClipDuration] = useState(30);
  const [autoEditOptions, setAutoEditOptions] = useState<AutoEditOptions>({
    autoReframe916: true,
    animatedCaptions: true,
    trimDeadAir: true,
  });
  const [isLoadingUrl, setIsLoadingUrl] = useState(false);

  // AI analysis & real upload % state
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [analysisPhase, setAnalysisPhase] = useState('');
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [intakeError, setIntakeError] = useState<string | null>(null);
  const [demoProgress, setDemoProgress] = useState<number | null>(null);

  // Playback state
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [loopClip, setLoopClip] = useState(true);

  // Local browser export & download manager state (100% client-side)
  const [exportQuality, setExportQuality] = useState<ExportQualityKey>('1080p');
  const [exportFps, setExportFps] = useState<ExportFps>(30);
  const [exportFormat, setExportFormat] = useState<ExportFormatKey>('mp4');
  const [includeCutPulseWatermark, setIncludeCutPulseWatermark] = useState(true);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [exportingClipId, setExportingClipId] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportJob, setExportJob] = useState<ActiveExportJob | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [onboardingStep, setOnboardingStep] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const musicAudioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const monitorSectionRef = useRef<HTMLElement | null>(null);
  const headerFileInputRef = useRef<HTMLInputElement | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);
  const lastBatchClipsRef = useRef<VideoClip[]>([]);
  const analysisAbortRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const onboardingCheckedRef = useRef(false);
  const prevDeveloperRef = useRef(false);
  const viewRef = useRef<WorkspaceView>('studio');
  const viewHistoryRef = useRef<WorkspaceView[]>(['studio']);
  const [canGoBack, setCanGoBack] = useState(false);
  const navDepthRef = useRef(1);
  const needsGestureGuardRef = useRef(true);
  const suppressNextPopRef = useRef(false);
  const modalsStateRef = useRef({
    account: false,
    feedback: false,
    onboarding: false,
    export: false,
  });
  const exportJobRef = useRef<ActiveExportJob | null>(null);
  const hasVideoRef = useRef(false);
  const lastBackExitAttemptRef = useRef(0);
  const showToastRef = useRef<(msg: string) => void>(() => {});

  const t = getTranslations(languageCode);
  const langMeta = getLanguageMeta(languageCode);
  const aiLanguage = getAiLanguageName(languageCode, customLanguage);
  const activeClip = clips.find((c) => c.id === activeClipId) ?? clips[0] ?? null;

  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  useEffect(() => {
    exportJobRef.current = exportJob;
    modalsStateRef.current = {
      account: accountModalOpen,
      feedback: feedbackModalOpen,
      onboarding: onboardingOpen,
      export: Boolean(exportJob),
    };
  }, [accountModalOpen, feedbackModalOpen, onboardingOpen, exportJob]);

  useEffect(() => {
    hasVideoRef.current = Boolean(videoSource);
  }, [videoSource]);

  const syncCanGoBack = useCallback(() => {
    setCanGoBack(viewHistoryRef.current.length > 1 || viewRef.current !== 'studio');
  }, []);

  const navigatePath = useCallback((nextPath: string) => {
    const normalized = nextPath.startsWith('/') ? nextPath : `/${nextPath}`;
    if (window.location.pathname !== normalized) {
      navDepthRef.current += 1;
      window.history.pushState(
        {
          cutpulseNav: true,
          depth: navDepthRef.current,
          view: viewRef.current,
          pathname: normalized,
        },
        '',
        normalized
      );
      needsGestureGuardRef.current = false;
    }
    setPathname(normalized);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const navigateView = useCallback(
    (nextView: WorkspaceView, opts?: { asyncTransition?: boolean }) => {
      const onLegal = Boolean(getLegalRoute(window.location.pathname));
      if (!onLegal && viewRef.current === nextView) return;
      const nextStack = [...viewHistoryRef.current.slice(-24), nextView];
      viewHistoryRef.current = nextStack;
      viewRef.current = nextView;
      navDepthRef.current += 1;
      window.history.pushState(
        { cutpulseNav: true, depth: navDepthRef.current, view: nextView },
        '',
        `/#${nextView}`
      );
      if (opts?.asyncTransition) {
        // Re-arm gesture guard on next tap so Chrome's History Manipulation Intervention never skips an async transition
        needsGestureGuardRef.current = true;
      } else {
        needsGestureGuardRef.current = false;
      }
      if (onLegal) {
        setPathname('/');
      }
      setView(nextView);
      syncCanGoBack();
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [syncCanGoBack]
  );

  const openModalWithHistory = useCallback(
    (modal: 'account' | 'feedback' | 'onboarding' | 'export') => {
      const curState = window.history.state as {
        cutpulseNav?: boolean;
        modal?: string | null;
      } | null;
      if (curState?.modal !== modal) {
        navDepthRef.current += 1;
        window.history.pushState(
          { cutpulseNav: true, depth: navDepthRef.current, view: viewRef.current, modal },
          '',
          `/#${viewRef.current}`
        );
      }
      if (modal === 'account') setAccountModalOpen(true);
      else if (modal === 'feedback') setFeedbackModalOpen(true);
      else if (modal === 'onboarding') setOnboardingOpen(true);
    },
    []
  );

  const closeModalCleanly = useCallback(
    (modal: 'account' | 'feedback' | 'onboarding' | 'export') => {
      if (modal === 'account') setAccountModalOpen(false);
      else if (modal === 'feedback') setFeedbackModalOpen(false);
      else if (modal === 'onboarding') setOnboardingOpen(false);
      else if (modal === 'export') {
        setExportJob((prev) => {
          if (prev?.downloadUrl?.startsWith('blob:')) {
            URL.revokeObjectURL(prev.downloadUrl);
          }
          prev?.batchItems?.forEach((item) => {
            if (item.downloadUrl?.startsWith('blob:') && item.downloadUrl !== prev.downloadUrl) {
              URL.revokeObjectURL(item.downloadUrl);
            }
          });
          return null;
        });
      }
      const curState = window.history.state as {
        cutpulseNav?: boolean;
        modal?: string | null;
      } | null;
      if (curState?.cutpulseNav && curState.modal === modal) {
        suppressNextPopRef.current = true;
        window.history.back();
      }
    },
    []
  );

  const handleGoBack = useCallback(() => {
    if (modalsStateRef.current.export) {
      const job = exportJobRef.current;
      if (job && (job.stage === 'rendering' || job.stage === 'encoding')) {
        showToastRef.current('Export in progress — tap Cancel Export to stop');
        return;
      }
      closeModalCleanly('export');
      return;
    }
    if (modalsStateRef.current.onboarding) {
      closeModalCleanly('onboarding');
      return;
    }
    if (modalsStateRef.current.feedback) {
      closeModalCleanly('feedback');
      return;
    }
    if (modalsStateRef.current.account) {
      closeModalCleanly('account');
      return;
    }

    // Pop cleanly from our in-app view history stack so tapping Back NEVER exits or restarts the app
    const stack = viewHistoryRef.current;
    if (stack.length > 1) {
      const nextStack = stack.slice(0, -1);
      const prevView = nextStack[nextStack.length - 1];
      viewHistoryRef.current = nextStack;
      viewRef.current = prevView;
      setView(prevView);
      syncCanGoBack();
      window.history.replaceState(
        { cutpulseNav: true, depth: Math.max(1, navDepthRef.current), view: prevView },
        '',
        `/#${prevView}`
      );
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    if (viewRef.current !== 'studio') {
      viewHistoryRef.current = ['studio'];
      viewRef.current = 'studio';
      setView('studio');
      syncCanGoBack();
      window.history.replaceState(
        { cutpulseNav: true, depth: 1, view: 'studio' },
        '',
        '/#studio'
      );
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [closeModalCleanly, syncCanGoBack]);

  // Native-style Android Back button & browser history handler with user-gesture guard arming
  useEffect(() => {
    const initialPath = window.location.pathname || '/';
    if (!getLegalRoute(initialPath)) {
      window.history.replaceState(
        { cutpulseNav: true, depth: 0, view: 'studio', isRootGuard: true },
        '',
        '/#root'
      );
      navDepthRef.current = 1;
      window.history.pushState(
        { cutpulseNav: true, depth: 1, view: 'studio' },
        '',
        '/#studio'
      );
    }

    // Arm a real user-activated history entry on first tap/key so Android Chrome's History Manipulation Intervention never skips past Studio & restarts the TWA
    const armUserGestureGuard = () => {
      if (!needsGestureGuardRef.current) return;
      if (getLegalRoute(window.location.pathname || '/')) return;
      needsGestureGuardRef.current = false;
      const curState = window.history.state as {
        cutpulseNav?: boolean;
        depth?: number;
        modal?: string | null;
        isRootGuard?: boolean;
      } | null;
      if (!curState?.cutpulseNav || curState.isRootGuard || (curState.depth ?? 0) <= 1) {
        const currentView = viewRef.current;
        const currentModal = curState?.modal ?? null;
        navDepthRef.current = Math.max(2, navDepthRef.current + 1);
        window.history.pushState(
          {
            cutpulseNav: true,
            depth: navDepthRef.current,
            view: currentView,
            modal: currentModal,
          },
          '',
          `/#${currentView}`
        );
      }
    };

    const onPopState = (event: PopStateEvent) => {
      if (suppressNextPopRef.current) {
        suppressNextPopRef.current = false;
        const st = event.state as { depth?: number } | null;
        if (typeof st?.depth === 'number') navDepthRef.current = st.depth;
        return;
      }

      const nextPath = window.location.pathname || '/';
      setPathname(nextPath);
      if (getLegalRoute(nextPath)) {
        return;
      }

      // 1. Close open modals cleanly without changing the underlying workspace screen
      if (modalsStateRef.current.export) {
        const job = exportJobRef.current;
        if (job && (job.stage === 'rendering' || job.stage === 'encoding')) {
          navDepthRef.current += 1;
          window.history.pushState(
            { cutpulseNav: true, depth: navDepthRef.current, view: viewRef.current, modal: 'export' },
            '',
            `/#${viewRef.current}`
          );
          showToastRef.current('Export in progress — tap Cancel Export to stop');
          return;
        }
        setExportJob((prev) => {
          if (prev?.downloadUrl?.startsWith('blob:')) {
            URL.revokeObjectURL(prev.downloadUrl);
          }
          prev?.batchItems?.forEach((item) => {
            if (item.downloadUrl?.startsWith('blob:') && item.downloadUrl !== prev.downloadUrl) {
              URL.revokeObjectURL(item.downloadUrl);
            }
          });
          return null;
        });
        return;
      }
      if (modalsStateRef.current.onboarding) {
        setOnboardingOpen(false);
        return;
      }
      if (modalsStateRef.current.feedback) {
        setFeedbackModalOpen(false);
        return;
      }
      if (modalsStateRef.current.account) {
        setAccountModalOpen(false);
        return;
      }

      const state = event.state as {
        cutpulseNav?: boolean;
        depth?: number;
        view?: WorkspaceView;
        isRootGuard?: boolean;
      } | null;

      // 2. Step back to the previous workspace page when available
      if (state?.cutpulseNav && state.view && !state.isRootGuard) {
        navDepthRef.current = state.depth ?? 1;
        if (state.view !== viewRef.current) {
          const stack = viewHistoryRef.current;
          if (stack.length > 1) {
            viewHistoryRef.current = stack.slice(0, -1);
          } else {
            viewHistoryRef.current = [state.view];
          }
          viewRef.current = state.view;
          setView(state.view);
          setCanGoBack(viewHistoryRef.current.length > 1 || state.view !== 'studio');
          window.scrollTo({ top: 0, behavior: 'auto' });
          return;
        }
        // If popped onto a duplicate guard entry with the same view, step back in our internal view stack
        if (viewHistoryRef.current.length > 1) {
          const nextStack = viewHistoryRef.current.slice(0, -1);
          const prevView = nextStack[nextStack.length - 1];
          viewHistoryRef.current = nextStack;
          viewRef.current = prevView;
          setView(prevView);
          setCanGoBack(nextStack.length > 1 || prevView !== 'studio');
          window.history.replaceState(
            { cutpulseNav: true, depth: Math.max(1, navDepthRef.current), view: prevView },
            '',
            `/#${prevView}`
          );
          window.scrollTo({ top: 0, behavior: 'auto' });
          return;
        }
      }

      // 3. If popping to root guard while still on a secondary tab (or with stack > 1), step back to previous view / Studio
      if (viewHistoryRef.current.length > 1) {
        const nextStack = viewHistoryRef.current.slice(0, -1);
        const prevView = nextStack[nextStack.length - 1];
        viewHistoryRef.current = nextStack;
        viewRef.current = prevView;
        navDepthRef.current = 1;
        setView(prevView);
        setCanGoBack(nextStack.length > 1 || prevView !== 'studio');
        window.history.pushState(
          { cutpulseNav: true, depth: 1, view: prevView },
          '',
          `/#${prevView}`
        );
        needsGestureGuardRef.current = true;
        window.scrollTo({ top: 0, behavior: 'auto' });
        return;
      }

      if (viewRef.current !== 'studio') {
        viewHistoryRef.current = ['studio'];
        viewRef.current = 'studio';
        navDepthRef.current = 1;
        setView('studio');
        setCanGoBack(false);
        window.history.pushState(
          { cutpulseNav: true, depth: 1, view: 'studio' },
          '',
          '/#studio'
        );
        needsGestureGuardRef.current = true;
        window.scrollTo({ top: 0, behavior: 'auto' });
        return;
      }

      // 4. Already on Studio root: require a second Back press within 2.5s to exit so accidental Back taps never restart/lose work
      const now = Date.now();
      if (now - lastBackExitAttemptRef.current > 2500) {
        lastBackExitAttemptRef.current = now;
        navDepthRef.current = 1;
        window.history.pushState(
          { cutpulseNav: true, depth: 1, view: 'studio' },
          '',
          '/#studio'
        );
        needsGestureGuardRef.current = true;
        showToastRef.current(
          hasVideoRef.current
            ? 'Press Back again to exit CutPulse'
            : 'Press Back again to exit'
        );
      }
    };

    window.addEventListener('pointerdown', armUserGestureGuard, { capture: true, passive: true });
    window.addEventListener('keydown', armUserGestureGuard, { capture: true, passive: true });
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('pointerdown', armUserGestureGuard, { capture: true });
      window.removeEventListener('keydown', armUserGestureGuard, { capture: true });
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  // Live online/offline listener so on-device editing continues seamlessly in airplane mode
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Firebase Auth listener — hydrates basic account profile, claims & server-verified Developer/Admin bypass
  useEffect(() => {
    let active = true;
    // Offline/slow-network safety guard so installed app never stalls on splash when offline
    const offlineGuard = window.setTimeout(() => {
      if (active) setAuthResolved(true);
    }, 2200);

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!active) return;
      window.clearTimeout(offlineGuard);
      setAuthUser(user);
      if (!user) {
        setAccountProfile(null);
        setAuthClaims(null);
        setServerDeveloperAccess(null);
        setAuthResolved(true);
        return;
      }
      try {
        const [prof, tokenResult, serverDev] = await Promise.all([
          fetchUserProfile(user.uid).catch(() => null),
          user.getIdTokenResult().catch(() => null),
          verifyDeveloperStatusOnServer(user),
        ]);
        if (!active) return;
        setAuthClaims(tokenResult?.claims ?? null);
        setServerDeveloperAccess(serverDev ? serverDev.isDeveloper : null);
        setAccountProfile((prev) => {
          if (prof) return prof;
          if (prev && prev.uid === user.uid && prev.acceptedTerms) return prev;
          return null;
        });
        if (prof?.preferredLanguage && prof.preferredLanguage.length >= 2) {
          setLanguageCode(prof.preferredLanguage);
        }
      } catch {
        if (!active) return;
        setAccountProfile((prev) =>
          prev && prev.uid === user.uid && prev.acceptedTerms ? prev : null
        );
      } finally {
        if (active) setAuthResolved(true);
      }
    });
    return () => {
      active = false;
      window.clearTimeout(offlineGuard);
      unsubscribe();
    };
  }, []);

  const clientDevAccess = evaluateClientDeveloperAccess(authUser, accountProfile, authClaims);
  const isDeveloper = Boolean(
    authUser && (clientDevAccess.isDeveloper || serverDeveloperAccess === true)
  );
  const isAdmin = isDeveloper;
  const hasStudioAccess =
    isDeveloper || guestAccess || Boolean(authUser && accountProfile?.acceptedTerms === true);

  // Automatically disable forced CutPulse watermark for Developer/Admin (keep default on for regular users)
  useEffect(() => {
    if (isDeveloper && !prevDeveloperRef.current) {
      setIncludeCutPulseWatermark(false);
    } else if (!isDeveloper && prevDeveloperRef.current) {
      setIncludeCutPulseWatermark(true);
    }
    prevDeveloperRef.current = isDeveloper;
  }, [isDeveloper]);

  // Apply RTL/LTR document direction
  useEffect(() => {
    document.documentElement.dir = langMeta.rtl ? 'rtl' : 'ltr';
    document.documentElement.lang = languageCode === 'custom' ? 'en' : languageCode;
  }, [langMeta.rtl, languageCode]);

  const handleLanguageChange = useCallback(
    (nextLang: string) => {
      setLanguageCode(nextLang);
      if (authUser && accountProfile) {
        void updateAccountPreferences(authUser.uid, { preferredLanguage: nextLang }).catch(() => {});
      }
    },
    [authUser, accountProfile]
  );

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 2800);
  }, []);

  useEffect(() => {
    showToastRef.current = showToast;
  }, [showToast]);

  // Auto-trigger lightweight 4-step onboarding tour once AFTER regular user signs in & accepts Terms (skipped for Developer/Admin)
  useEffect(() => {
    if (!hasStudioAccess || isDeveloper) return;
    if (onboardingCheckedRef.current) return;
    if (getLegalRoute(pathname)) return;
    onboardingCheckedRef.current = true;
    if (!isOnboardingCompleted(authUser?.uid)) {
      const timer = window.setTimeout(() => {
        setOnboardingStep(0);
        setOnboardingOpen(true);
      }, 450);
      return () => window.clearTimeout(timer);
    }
  }, [authUser?.uid, hasStudioAccess, isDeveloper, pathname]);

  const handleCompleteOrSkipTour = useCallback(() => {
    markOnboardingCompleted(authUser?.uid);
    closeModalCleanly('onboarding');
  }, [authUser?.uid, closeModalCleanly]);

  const handleReplayGuide = useCallback(() => {
    if (getLegalRoute(pathname)) {
      navigatePath('/');
    }
    navigateView('studio');
    setOnboardingStep(0);
    openModalWithHistory('onboarding');
  }, [navigatePath, navigateView, openModalWithHistory, pathname]);

  const handleShareApp = useCallback(async () => {
    const result = await shareCutPulseApp();
    if (result === 'shared') {
      showToast('Thanks for sharing CutPulse!');
    } else if (result === 'copied') {
      showToast('Link copied! Share CutPulse anywhere.');
    } else {
      showToast('Copy the page URL to share CutPulse.');
    }
  }, [showToast]);

  const handleClipCountChange = useCallback(
    (nextCount: number) => {
      if (Number.isNaN(nextCount)) {
        setClipCount(1);
        return;
      }
      if (!isDeveloper && nextCount > MAX_CLIPS_PER_BATCH) {
        setClipCount(MAX_CLIPS_PER_BATCH);
        showToast(
          `Batch limit is ${MAX_CLIPS_PER_BATCH} clips per project to keep your browser smooth.`
        );
        return;
      }
      setClipCount(Math.max(1, Math.round(nextCount)));
    },
    [isDeveloper, showToast]
  );

  useEffect(() => {
    return () => {
      if (videoSource?.url) URL.revokeObjectURL(videoSource.url);
    };
  }, [videoSource?.url]);

  useEffect(() => {
    return () => {
      if (musicTrack?.url) URL.revokeObjectURL(musicTrack.url);
    };
  }, [musicTrack?.url]);

  // Captured Stills stay 100% in local browser memory and clear automatically when the session ends
  useEffect(() => {
    const clearSessionStills = () => {
      setStills([]);
    };
    window.addEventListener('pagehide', clearSessionStills);
    return () => {
      window.removeEventListener('pagehide', clearSessionStills);
      setStills([]);
    };
  }, []);

  // Undo / Redo helper
  const commitClipsChange = useCallback(
    (updater: (prev: VideoClip[]) => VideoClip[], recordHistory = true) => {
      setClips((prev) => {
        const next = updater(prev);
        if (recordHistory) {
          setPastClips((past) => [...past.slice(-(MAX_HISTORY - 1)), prev]);
          setFutureClips([]);
        }
        return next;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setPastClips((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      setFutureClips((future) => [clips, ...future.slice(0, MAX_HISTORY - 1)]);
      setClips(previous);
      showToast('Undid last edit');
      return past.slice(0, -1);
    });
  }, [clips, showToast]);

  const handleRedo = useCallback(() => {
    setFutureClips((future) => {
      if (future.length === 0) return future;
      const next = future[0];
      setPastClips((past) => [...past.slice(-(MAX_HISTORY - 1)), clips]);
      setClips(next);
      showToast('Redid edit');
      return future.slice(1);
    });
  }, [clips, showToast]);

  const defaultAspectForPlatforms = useCallback((_platforms: PlatformTarget[]) => {
    return 'original' as const;
  }, []);

  const cancelAiAnalysis = useCallback(() => {
    analysisAbortRef.current?.abort();
    analysisAbortRef.current = null;
    setIsAnalyzing(false);
    setUploadProgress(null);
    setAnalysisPhase('');
    showToast('Cancelled scan — you can cut clips manually anytime');
  }, [showToast]);

  // 100% Local In-Browser Highlight Clip Detection (zero Gemini API or server dependency)
  const runAiAnalysis = useCallback(
    async (source: VideoSourceMeta, promptOverride?: string) => {
      analysisAbortRef.current?.abort();
      const controller = new AbortController();
      analysisAbortRef.current = controller;

      setIsAnalyzing(true);
      setUploadProgress(5);
      setAnalysisPhase('Scanning video locally in browser...');
      setAnalysisError(null);

      try {
        const promptToUse = promptOverride !== undefined ? promptOverride : focusPrompt;
        const initialAspect = defaultAspectForPlatforms(selectedPlatforms);

        const mappedClips = await detectLocalHighlightClips({
          videoUrl: source.url,
          videoFile: source.file,
          videoName: source.name,
          duration: source.duration,
          clipCount,
          minClipDuration,
          maxClipDuration,
          aspectRatio: initialAspect,
          platforms: selectedPlatforms,
          focusPrompt: promptToUse,
          autoEdit: autoEditOptions,
          unlimited: isDeveloper,
          onProgress: (pct, phase) => {
            setUploadProgress(pct);
            setAnalysisPhase(phase);
          },
          signal: controller.signal,
        });

        setClips(mappedClips);
        setPastClips([]);
        setFutureClips([]);
        if (mappedClips.length > 0) {
          setActiveClipId(mappedClips[0].id);
          if (videoRef.current) {
            videoRef.current.currentTime = mappedClips[0].startTime;
            setCurrentTime(mappedClips[0].startTime);
          }
          navigateView('clips', { asyncTransition: true });
        }
        showToast(`Auto-edited ${mappedClips.length} scored highlight clips locally in your browser`);

        // Capture best still frames 100% locally in browser memory
        captureBestFramesForClips(source.url, mappedClips)
          .then((captured) => {
            if (captured.length === 0) return;
            const thumbByClipId = new Map(captured.map((item) => [item.clipId, item.dataUrl]));
            setClips((prev) =>
              prev.map((clip) => {
                const thumb = thumbByClipId.get(clip.id);
                return thumb ? { ...clip, thumbnailUrl: thumb } : clip;
              })
            );
            const autoStills: CapturedStill[] = captured.map((item, idx) => ({
              id: `auto-still-${Date.now()}-${idx}`,
              clipId: item.clipId,
              clipTitle: item.clipTitle,
              timestamp: item.timestamp,
              aspectRatio: item.aspectRatio,
              dataUrl: item.dataUrl,
              width: item.width,
              height: item.height,
              createdAt: new Date().toISOString(),
              autoCaptured: true,
            }));
            setStills((prev) => [...autoStills, ...prev]);
          })
          .catch(() => {});
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setAnalysisError(
            'Local clip scan was cancelled. Click Re-scan or use Cut Here to trim manually.'
          );
        } else {
          const msg = err instanceof Error ? err.message : 'Unable to scan video locally.';
          setAnalysisError(msg);
        }
      } finally {
        if (analysisAbortRef.current === controller) {
          analysisAbortRef.current = null;
        }
        setIsAnalyzing(false);
        setUploadProgress(null);
        setAnalysisPhase('');
      }
    },
    [
      autoEditOptions,
      clipCount,
      defaultAspectForPlatforms,
      focusPrompt,
      isDeveloper,
      maxClipDuration,
      minClipDuration,
      navigateView,
      selectedPlatforms,
      showToast,
    ]
  );

  const loadVideoFile = useCallback(
    async (file: File, isDemo = false, knownDuration?: number) => {
      setIntakeError(null);
      setAnalysisError(null);

      const isVideoMime = file.type.startsWith('video/');
      const isVideoExt = VIDEO_EXT_REGEX.test(file.name || '');
      if (!isVideoMime && !isVideoExt) {
        setIntakeError('Please select a valid video file (MP4, WebM, MOV, or M4V).');
        return;
      }

      const url = URL.createObjectURL(file);
      const probe = document.createElement('video');
      probe.preload = 'metadata';
      probe.muted = true;
      probe.playsInline = true;
      probe.src = url;

      try {
        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(() => resolve(), 5000);
          probe.onloadedmetadata = () => {
            window.clearTimeout(timer);
            resolve();
          };
          probe.onerror = () => {
            window.clearTimeout(timer);
            reject(new Error('Could not read video metadata in this browser.'));
          };
          probe.load();
        });

        const rawDuration = probe.duration;
        const duration =
          knownDuration && knownDuration > 0
            ? knownDuration
            : Number.isFinite(rawDuration) && rawDuration > 0
              ? rawDuration
              : 10;

        const meta: VideoSourceMeta = {
          name: file.name,
          url,
          file,
          duration,
          width: probe.videoWidth || 1280,
          height: probe.videoHeight || 720,
          sizeBytes: file.size,
          mimeType: file.type,
          isDemo,
        };

        setVideoSource((prev) => {
          if (prev?.url) URL.revokeObjectURL(prev.url);
          return meta;
        });
        setClips([]);
        setPastClips([]);
        setFutureClips([]);
        setActiveClipId(null);
        setStills([]);
        setFilmstrip([]);
        setCurrentTime(0);
        setIsPlaying(false);
        viewHistoryRef.current = ['studio'];
        viewRef.current = 'studio';
        setView('studio');
        syncCanGoBack();

        extractFilmstripThumbnails(url, duration, 10).then((thumbs) => {
          setFilmstrip(thumbs);
        });

        await runAiAnalysis(meta);
      } catch (err) {
        URL.revokeObjectURL(url);
        setIntakeError(err instanceof Error ? err.message : 'Unable to open that video file.');
      }
    },
    [runAiAnalysis, syncCanGoBack]
  );

  // Load a direct HTTPS video file link 100% client-side in the browser (zero server media proxy)
  const handleLoadVideoUrl = useCallback(
    async (rawUrl: string) => {
      setIntakeError(null);
      setAnalysisError(null);

      let parsed: URL;
      try {
        parsed = new URL(rawUrl.trim());
      } catch {
        setIntakeError('Please enter a valid HTTPS direct video link (e.g. https://.../video.mp4).');
        return;
      }

      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        setIntakeError('Only HTTPS direct video links are supported.');
        return;
      }

      const host = parsed.hostname.toLowerCase();
      if (
        host.includes('youtube.com') ||
        host.includes('youtu.be') ||
        host.includes('tiktok.com') ||
        host.includes('instagram.com') ||
        host.includes('vimeo.com') ||
        host.includes('x.com') ||
        host.includes('twitter.com')
      ) {
        setIntakeError(
          'Social platform pages block direct browser video downloads for copyright/CORS protection. Download your MP4 first, then drop it above for 100% private local editing.'
        );
        return;
      }

      setIsLoadingUrl(true);
      try {
        const res = await fetch(parsed.toString(), { mode: 'cors' });
        if (!res.ok) {
          throw new Error(`Could not fetch video link (HTTP ${res.status}).`);
        }
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        const urlName = parsed.pathname.split('/').pop() || 'linked-video.mp4';
        if (!contentType.startsWith('video/') && !VIDEO_EXT_REGEX.test(urlName)) {
          throw new Error(
            'That link did not return a direct video file (.mp4, .webm, or .mov). Please use a direct media URL or drop a local file.'
          );
        }
        const contentLen = Number(res.headers.get('content-length') || '0');
        if (!isDeveloper && contentLen > 250 * 1024 * 1024) {
          throw new Error(
            'Linked video exceeds the 250 MB browser memory limit. Please upload a smaller file or shorter segment.'
          );
        }

        const blob = await res.blob();
        if (!isDeveloper && blob.size > 250 * 1024 * 1024) {
          throw new Error('Linked video exceeds the 250 MB browser memory limit.');
        }

        const safeName = VIDEO_EXT_REGEX.test(urlName) ? urlName : `${urlName}.mp4`;
        const file = new File([blob], safeName, {
          type: blob.type || contentType || 'video/mp4',
        });
        await loadVideoFile(file);
      } catch (err) {
        const msg =
          err instanceof TypeError
            ? 'This video host blocks browser cross-origin access (CORS). Download the video to your device and drop it above to edit locally.'
            : err instanceof Error
              ? err.message
              : 'Could not load video from that link.';
        setIntakeError(msg);
      } finally {
        setIsLoadingUrl(false);
      }
    },
    [isDeveloper, loadVideoFile]
  );

  const handleSelectMusicFile = useCallback(
    async (file: File) => {
      const isAudioMime = file.type.startsWith('audio/');
      const isAudioExt = AUDIO_EXT_REGEX.test(file.name || '');
      if (!isAudioMime && !isAudioExt) {
        showToast('Please pick a valid audio file (MP3, WAV, M4A, AAC, OGG)');
        return;
      }
      if (!isDeveloper && file.size > 40 * 1024 * 1024) {
        showToast('Background music track must be under 40 MB');
        return;
      }

      const url = URL.createObjectURL(file);
      const probe = new Audio(url);
      let duration = 30;
      try {
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, 3000);
          probe.onloadedmetadata = () => {
            window.clearTimeout(timer);
            if (Number.isFinite(probe.duration) && probe.duration > 0) {
              duration = probe.duration;
            }
            resolve();
          };
          probe.onerror = () => {
            window.clearTimeout(timer);
            resolve();
          };
          probe.load();
        });
      } catch {
        // default 30s
      }

      setMusicTrack((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return {
          name: file.name,
          url,
          file,
          duration,
          sizeBytes: file.size,
        };
      });
      showToast(`Added music track: ${file.name}`);
    },
    [isDeveloper, showToast]
  );

  const handleRemoveMusicTrack = useCallback(() => {
    if (musicAudioRef.current) {
      musicAudioRef.current.pause();
    }
    setMusicTrack((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return null;
    });
    showToast('Removed background music track');
  }, [showToast]);

  const handleGenerateDemoVideo = async () => {
    setIntakeError(null);
    setDemoProgress(0);
    try {
      const { file: demoFile, duration } = await generateSampleStudioVideo(
        studioPreviewImg,
        (pct) => {
          setDemoProgress(pct);
        }
      );
      setDemoProgress(null);
      await loadVideoFile(demoFile, true, duration);
    } catch (err) {
      setDemoProgress(null);
      setIntakeError(err instanceof Error ? err.message : 'Could not build studio demo reel.');
    }
  };

  // Live audio gain & mute synchronization for both video & background music
  useEffect(() => {
    const video = videoRef.current;
    if (video) {
      const clipMuted = activeClip?.style.muteAudio ?? false;
      const volPct = activeClip?.style.volume ?? 100;
      video.muted = isMuted || clipMuted || volPct <= 0;
      video.volume = Math.max(0, Math.min(1, volPct / 100));
    }
    const music = musicAudioRef.current;
    if (music) {
      const musVol = activeClip?.style.musicVolume ?? 45;
      music.muted = isMuted || musVol <= 0;
      music.volume = Math.max(0, Math.min(1, musVol / 100));
      music.loop = activeClip?.style.musicLoop !== false;
    }
  }, [
    isMuted,
    videoSource,
    musicTrack,
    activeClip?.style.muteAudio,
    activeClip?.style.volume,
    activeClip?.style.musicVolume,
    activeClip?.style.musicLoop,
  ]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeClip) return;
    video.playbackRate = activeClip.style.playbackRate || 1;
  }, [activeClip?.style.playbackRate, activeClip?.id]);

  // Sync background music playback with main video play/pause
  useEffect(() => {
    const music = musicAudioRef.current;
    if (!music || !musicTrack) return;
    if (isPlaying) {
      const offset = activeClip?.style.musicStartOffset ?? 0;
      const clipElapsed = Math.max(
        0,
        ((videoRef.current?.currentTime ?? 0) - (activeClip?.startTime ?? 0)) /
          (activeClip?.style.playbackRate || 1)
      );
      const targetPos = (offset + clipElapsed) % Math.max(0.5, musicTrack.duration);
      if (Math.abs(music.currentTime - targetPos) > 0.35) {
        music.currentTime = targetPos;
      }
      music.play().catch(() => {});
    } else {
      music.pause();
    }
  }, [isPlaying, musicTrack, activeClip?.id, activeClip?.style.musicStartOffset]);

  const renderCurrentCanvasFrame = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2) return;

    const style = activeClip?.style ?? DEFAULT_CLIP_STYLE;
    const rawW = video.videoWidth || videoSource?.width || 1280;
    const rawH = video.videoHeight || videoSource?.height || 720;
    const effW = style.rotation === 90 || style.rotation === 270 ? rawH : rawW;
    const effH = style.rotation === 90 || style.rotation === 270 ? rawW : rawH;
    const dims = getAspectDimensions(style.aspectRatio, effW, effH);
    const previewW = Math.round((dims.width * 0.5) / 2) * 2;
    const previewH = Math.round((dims.height * 0.5) / 2) * 2;

    if (canvas.width !== previewW || canvas.height !== previewH) {
      canvas.width = previewW;
      canvas.height = previewH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    drawClipFrameToCanvas({
      ctx,
      canvasWidth: previewW,
      canvasHeight: previewH,
      video,
      style,
      captions: activeClip?.captions ?? [],
      currentTime: video.currentTime,
      clipStartTime: activeClip?.startTime ?? 0,
      clipEndTime: activeClip?.endTime ?? (videoSource?.duration || 10),
      includeCutPulseWatermark,
    });
  }, [
    activeClip,
    includeCutPulseWatermark,
    videoSource?.duration,
    videoSource?.height,
    videoSource?.width,
  ]);

  useEffect(() => {
    if (view !== 'studio' || !videoSource) return;

    let rafId = 0;

    const tick = () => {
      const video = videoRef.current;
      if (video) {
        if (activeClip && isPlaying) {
          if (video.currentTime >= activeClip.endTime) {
            if (loopClip) {
              video.currentTime = activeClip.startTime;
              if (musicAudioRef.current && musicTrack) {
                musicAudioRef.current.currentTime = activeClip.style.musicStartOffset ?? 0;
              }
            } else {
              video.pause();
              musicAudioRef.current?.pause();
              setIsPlaying(false);
            }
          }
        }
        setCurrentTime(video.currentTime);
        renderCurrentCanvasFrame();
      }
      if (isPlaying) {
        rafId = requestAnimationFrame(tick);
      }
    };

    renderCurrentCanvasFrame();
    if (isPlaying) {
      rafId = requestAnimationFrame(tick);
    }

    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, loopClip, activeClip, view, videoSource, musicTrack, renderCurrentCanvasFrame]);

  const seekTo = useCallback(
    (time: number) => {
      const video = videoRef.current;
      if (!video || !videoSource) return;
      const clamped = Math.max(0, Math.min(videoSource.duration, time));
      try {
        video.currentTime = clamped;
      } catch {
        // ignore seek before metadata
      }
      setCurrentTime(clamped);
      // Force immediate redraw once the browser decodes the seeked frame (critical on Android Brave/Chrome)
      const onSeekedOnce = () => {
        video.removeEventListener('seeked', onSeekedOnce);
        requestAnimationFrame(() => renderCurrentCanvasFrame());
      };
      video.addEventListener('seeked', onSeekedOnce, { once: true });
      if (video.readyState >= 2) {
        requestAnimationFrame(() => renderCurrentCanvasFrame());
      }
    },
    [renderCurrentCanvasFrame, videoSource]
  );

  const handleStepFrame = useCallback(
    (deltaFrames: number) => {
      const video = videoRef.current;
      if (!video || !videoSource) return;
      if (!video.paused) {
        video.pause();
        musicAudioRef.current?.pause();
        setIsPlaying(false);
      }
      seekTo(video.currentTime + deltaFrames / 30);
    },
    [seekTo, videoSource]
  );

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;

    if (video.paused) {
      if (
        activeClip &&
        (video.currentTime < activeClip.startTime - 0.05 ||
          video.currentTime >= activeClip.endTime - 0.05)
      ) {
        video.currentTime = activeClip.startTime;
      }
      const startPlay = () =>
        video
          .play()
          .then(() => {
            setIsPlaying(true);
            requestAnimationFrame(() => renderCurrentCanvasFrame());
          })
          .catch(() => {
            // Mobile browsers occasionally reject unmuted play(); retry muted so playback always works smoothly
            video.muted = true;
            setIsMuted(true);
            video
              .play()
              .then(() => {
                setIsPlaying(true);
                requestAnimationFrame(() => renderCurrentCanvasFrame());
                showToast('Playing muted — tap speaker to unmute');
              })
              .catch(() => {
                setIsPlaying(false);
                showToast('Tap Play again to start video playback');
              });
          });
      startPlay();
    } else {
      video.pause();
      musicAudioRef.current?.pause();
      setIsPlaying(false);
    }
  }, [activeClip, renderCurrentCanvasFrame, showToast]);

  const handleSelectClip = useCallback(
    (clipId: string) => {
      setActiveClipId(clipId);
      const found = clips.find((c) => c.id === clipId);
      if (found) {
        const video = videoRef.current;
        if (video && !video.paused) {
          video.pause();
          musicAudioRef.current?.pause();
          setIsPlaying(false);
        }
        seekTo(found.startTime);
      }
      if (typeof window !== 'undefined' && window.innerWidth < 1024 && viewRef.current === 'studio') {
        requestAnimationFrame(() => {
          monitorSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
    },
    [clips, seekTo]
  );

  const handleUpdateClip = useCallback(
    (clipId: string, updater: (prev: VideoClip) => VideoClip) => {
      commitClipsChange((prev) => prev.map((c) => (c.id === clipId ? updater(c) : c)));
    },
    [commitClipsChange]
  );

  const handleUpdateClipRange = useCallback(
    (clipId: string, startTime: number, endTime: number) => {
      commitClipsChange((prev) =>
        prev.map((c) => (c.id === clipId ? { ...c, startTime, endTime } : c))
      );
    },
    [commitClipsChange]
  );

  const handleDeleteClip = useCallback(
    (clipId: string) => {
      commitClipsChange((prev) => {
        const remaining = prev.filter((c) => c.id !== clipId);
        if (activeClipId === clipId) {
          setActiveClipId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
    },
    [activeClipId, commitClipsChange]
  );

  const handleSplitClipAtPlayhead = useCallback(() => {
    if (!activeClip) return;
    if (!isDeveloper && clips.length >= MAX_CLIPS_PER_BATCH) {
      showToast(
        `Clip batch limit reached (max ${MAX_CLIPS_PER_BATCH} clips) to keep your browser responsive.`
      );
      return;
    }
    const splitPoint = Number(currentTime.toFixed(2));
    if (splitPoint <= activeClip.startTime + 0.5 || splitPoint >= activeClip.endTime - 0.5) {
      showToast('Move the playhead inside the clip to split it');
      return;
    }

    const firstHalf: VideoClip = {
      ...activeClip,
      title: `${activeClip.title} (Part 1)`,
      endTime: splitPoint,
      captions: activeClip.captions
        .filter((cap) => cap.startTime < splitPoint)
        .map((cap) => ({ ...cap, endTime: Math.min(cap.endTime, splitPoint) })),
      style: {
        ...activeClip.style,
        textOverlays: (activeClip.style.textOverlays ?? []).map((ov) => ({
          ...ov,
          endTime: Math.min(ov.endTime, splitPoint),
        })),
      },
    };

    const secondId = `clip-split-${Date.now()}`;
    const secondHalf: VideoClip = {
      ...activeClip,
      id: secondId,
      title: `${activeClip.title} (Part 2)`,
      startTime: splitPoint,
      captions: activeClip.captions
        .filter((cap) => cap.endTime > splitPoint)
        .map((cap) => ({ ...cap, startTime: Math.max(cap.startTime, splitPoint) })),
      style: {
        ...activeClip.style,
        textOverlays: (activeClip.style.textOverlays ?? []).map((ov) => ({
          ...ov,
          id: `${ov.id}-p2`,
          startTime: Math.max(ov.startTime, splitPoint),
        })),
      },
    };

    commitClipsChange((prev) => {
      const idx = prev.findIndex((c) => c.id === activeClip.id);
      if (idx < 0) return prev;
      const next = [...prev];
      next.splice(idx, 1, firstHalf, secondHalf);
      return next;
    });
    setActiveClipId(secondId);
    showToast(`Split clip at ${formatTimecode(splitPoint)}`);
  }, [activeClip, clips.length, commitClipsChange, currentTime, isDeveloper, showToast]);

  const handleDuplicateClip = useCallback(() => {
    if (!activeClip) return;
    if (!isDeveloper && clips.length >= MAX_CLIPS_PER_BATCH) {
      showToast(
        `Clip batch limit reached (max ${MAX_CLIPS_PER_BATCH} clips) to keep your browser responsive.`
      );
      return;
    }
    const dupId = `clip-dup-${Date.now()}`;
    const duplicate: VideoClip = {
      ...activeClip,
      id: dupId,
      title: `${activeClip.title} (Copy)`,
      style: {
        ...activeClip.style,
        textOverlays: (activeClip.style.textOverlays ?? []).map((ov) => ({
          ...ov,
          id: `${ov.id}-dup`,
        })),
      },
    };
    commitClipsChange((prev) => [...prev, duplicate]);
    setActiveClipId(dupId);
    showToast('Duplicated active clip');
  }, [activeClip, clips.length, commitClipsChange, isDeveloper, showToast]);

  const handleAddCustomClip = useCallback(() => {
    if (!videoSource) return;
    if (!isDeveloper && clips.length >= MAX_CLIPS_PER_BATCH) {
      showToast(
        `Clip batch limit reached (max ${MAX_CLIPS_PER_BATCH} clips) to keep your browser responsive.`
      );
      return;
    }
    const preferredLen = Math.round((minClipDuration + maxClipDuration) / 2);
    const start = Math.max(0, Math.min(currentTime, Math.max(0, videoSource.duration - 1.5)));
    const end = Math.min(videoSource.duration, Number((start + preferredLen).toFixed(2)));
    const baseStyle = activeClip?.style ?? {
      ...DEFAULT_CLIP_STYLE,
      aspectRatio: defaultAspectForPlatforms(selectedPlatforms),
    };
    const newClip: VideoClip = {
      id: `clip-custom-${Date.now()}`,
      title: `Custom Cut ${clips.length + 1}`,
      startTime: Number(start.toFixed(2)),
      endTime: Math.max(start + 1, end),
      summary: 'Manual clip range selected directly on the timeline.',
      whyItWorks: 'Custom range trimmed by you.',
      recommendedPlatforms: selectedPlatforms.length ? selectedPlatforms : ['tiktok', 'youtube'],
      captions: [],
      style: { ...baseStyle, hookText: `Custom Cut ${clips.length + 1}` },
      isCustom: true,
    };
    commitClipsChange((prev) => [...prev, newClip].sort((a, b) => a.startTime - b.startTime));
    setActiveClipId(newClip.id);
    seekTo(newClip.startTime);
    showToast('Added custom clip at playhead');
  }, [
    activeClip?.style,
    clips.length,
    commitClipsChange,
    currentTime,
    defaultAspectForPlatforms,
    isDeveloper,
    maxClipDuration,
    minClipDuration,
    seekTo,
    selectedPlatforms,
    showToast,
    videoSource,
  ]);

  const handleApplyStyleToAll = useCallback(
    (style: ClipStyleSettings) => {
      commitClipsChange((prev) =>
        prev.map((c) => ({
          ...c,
          style: {
            ...style,
            hookText: c.style.hookText,
          },
        }))
      );
    },
    [commitClipsChange]
  );

  // Full Pro Keyboard Shortcuts in Studio
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!hasStudioAccess || getLegalRoute(pathname) || accountModalOpen || feedbackModalOpen) return;
      if (view !== 'studio' || !videoSource) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleStepFrame(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleStepFrame(1);
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSplitClipAtPlayhead();
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setIsMuted((m) => !m);
      } else if (e.key.toLowerCase() === 'i' && activeClip) {
        e.preventDefault();
        handleUpdateClipRange(
          activeClip.id,
          Math.min(activeClip.endTime - 0.8, Number(currentTime.toFixed(2))),
          activeClip.endTime
        );
      } else if (e.key.toLowerCase() === 'o' && activeClip) {
        e.preventDefault();
        handleUpdateClipRange(
          activeClip.id,
          activeClip.startTime,
          Math.max(activeClip.startTime + 0.8, Number(currentTime.toFixed(2)))
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    accountModalOpen,
    activeClip,
    currentTime,
    feedbackModalOpen,
    handleRedo,
    handleSplitClipAtPlayhead,
    handleStepFrame,
    handleUndo,
    handleUpdateClipRange,
    hasStudioAccess,
    pathname,
    togglePlay,
    videoSource,
    view,
  ]);

  const handleCaptureFrame = useCallback(
    (format: 'png' | 'jpeg' = 'png') => {
      const video = videoRef.current;
      if (!video || !videoSource || video.readyState < 2) return;

      const style = activeClip?.style ?? DEFAULT_CLIP_STYLE;
      const rawW = video.videoWidth || videoSource.width;
      const rawH = video.videoHeight || videoSource.height;
      const effW = style.rotation === 90 || style.rotation === 270 ? rawH : rawW;
      const effH = style.rotation === 90 || style.rotation === 270 ? rawW : rawH;
      const dims = getAspectDimensions(style.aspectRatio, effW, effH);
      const offscreen = document.createElement('canvas');
      offscreen.width = dims.width;
      offscreen.height = dims.height;
      const ctx = offscreen.getContext('2d');
      if (!ctx) return;

      drawClipFrameToCanvas({
        ctx,
        canvasWidth: dims.width,
        canvasHeight: dims.height,
        video,
        style,
        captions: activeClip?.captions ?? [],
        currentTime: video.currentTime,
        clipStartTime: activeClip?.startTime ?? 0,
        clipEndTime: activeClip?.endTime ?? videoSource.duration,
      });

      // Always keep captured stills in local React memory as true PNGs (never uploaded or persisted)
      const pngDataUrl = offscreen.toDataURL('image/png');

      const newStill: CapturedStill = {
        id: `still-${Date.now()}`,
        clipId: activeClip?.id ?? 'source',
        clipTitle: activeClip?.title ?? videoSource.name,
        timestamp: video.currentTime,
        aspectRatio: style.aspectRatio,
        dataUrl: pngDataUrl,
        width: dims.width,
        height: dims.height,
        createdAt: new Date().toISOString(),
      };

      setStills((prev) => [newStill, ...prev]);

      if (format === 'jpeg') {
        const jpegDataUrl = offscreen.toDataURL('image/jpeg', 0.94);
        const a = document.createElement('a');
        a.href = jpegDataUrl;
        a.download = `${newStill.clipTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-cover.jpg`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        showToast('Saved cover JPG & added PNG to Captured Stills');
      } else {
        showToast(
          `Captured ${dims.width}×${dims.height} frame at ${formatTimecode(video.currentTime)}`
        );
      }
    },
    [activeClip, showToast, videoSource]
  );

  const handleDownloadSrt = useCallback(() => {
    if (!activeClip) return;
    const srt = generateSrtContent(activeClip);
    if (!srt.trim()) return;
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug =
      activeClip.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'cutpulse-clip';
    a.href = url;
    a.download = `${slug}.srt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Downloaded .SRT subtitle file');
  }, [activeClip, showToast]);

  const triggerFileDownload = useCallback((url: string, fileName: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }, []);

  const closeExportModal = useCallback(() => {
    closeModalCleanly('export');
  }, [closeModalCleanly]);

  const handleExportClip = useCallback(
    async (
      qualityOverride?: ExportQualityKey,
      fpsOverride?: ExportFps,
      clipOverride?: VideoClip,
      formatOverride?: ExportFormatKey
    ) => {
      const targetClip = clipOverride ?? activeClip;
      if (!videoSource || !targetClip) return;

      if (exportAbortRef.current) {
        showToast('An export is already in progress — cancel it first or wait for it to finish.');
        return;
      }

      const quality = qualityOverride ?? exportQuality;
      const fps = fpsOverride ?? exportFps;
      const format = formatOverride ?? exportFormat;

      if (videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
        musicAudioRef.current?.pause();
        setIsPlaying(false);
      }

      openModalWithHistory('export');
      setExportJob((prev) => {
        if (prev?.downloadUrl?.startsWith('blob:')) {
          URL.revokeObjectURL(prev.downloadUrl);
        }
        prev?.batchItems?.forEach((item) => {
          if (item.downloadUrl?.startsWith('blob:') && item.downloadUrl !== prev.downloadUrl) {
            URL.revokeObjectURL(item.downloadUrl);
          }
        });
        return {
          clipId: targetClip.id,
          clipTitle: targetClip.title,
          aspectRatio: targetClip.style.aspectRatio,
          quality,
          fps,
          format,
          stage: 'rendering',
          progress: 2,
        };
      });

      setExportError(null);
      setExportingClipId(targetClip.id);
      setExportProgress(2);
      const controller = new AbortController();
      exportAbortRef.current = controller;

      try {
        // 100% Local In-Browser Export (zero server upload, zero Gemini API dependency)
        const result =
          format === 'mp3'
            ? await exportClipAudioLocally({
                videoFile: videoSource.file,
                videoUrl: videoSource.url,
                musicTrack,
                clip: targetClip,
                onProgress: (pct) => {
                  setExportProgress(pct);
                  setExportJob((prev) => (prev ? { ...prev, progress: pct } : prev));
                },
                onStage: (stage) => {
                  setExportJob((prev) => (prev ? { ...prev, stage } : prev));
                },
                signal: controller.signal,
              })
            : await exportClipAsVideo({
                videoUrl: videoSource.url,
                musicTrack,
                clip: targetClip,
                quality,
                fps,
                includeCutPulseWatermark,
                onProgress: (pct) => {
                  setExportProgress(pct);
                  setExportJob((prev) => (prev ? { ...prev, progress: pct } : prev));
                },
                onStage: (stage) => {
                  setExportJob((prev) => (prev ? { ...prev, stage } : prev));
                },
                signal: controller.signal,
              });

        const dlUrl = URL.createObjectURL(result.blob);
        const kit = targetClip.publishingKit;
        const socialCopy = {
          tiktokText: kit
            ? `${kit.tiktok.caption}\n${kit.tiktok.hashtags.join(' ')}`
            : `${targetClip.title} #shorts #tiktok`,
          youtubeText: kit
            ? `${kit.youtube.title}\n\n${kit.youtube.description}`
            : `${targetClip.title} #Shorts`,
          instagramText: kit
            ? `${kit.instagram.caption}\n${kit.instagram.hashtags.join(' ')}`
            : `${targetClip.title} #reels`,
        };

        setExportJob((prev) =>
          prev
            ? {
                ...prev,
                stage: 'ready',
                progress: 100,
                downloadUrl: dlUrl,
                streamUrl: dlUrl,
                fileName: result.fileName,
                sizeBytes: result.sizeBytes,
                width: result.width,
                height: result.height,
                socialCopy,
              }
            : null
        );
        triggerFileDownload(dlUrl, result.fileName);
        showToast(`${result.extension.toUpperCase()} ready locally: ${result.fileName}`);
      } catch (err) {
        if (err instanceof Error && err.message === 'Export cancelled.') {
          closeModalCleanly('export');
          showToast('Export cancelled');
        } else {
          const msg = err instanceof Error ? err.message : 'Failed to export video clip locally.';
          setExportError(msg);
          setExportJob((prev) =>
            prev ? { ...prev, stage: 'error', errorMessage: msg } : null
          );
        }
      } finally {
        exportAbortRef.current = null;
        setExportingClipId(null);
        setExportProgress(null);
      }
    },
    [
      activeClip,
      closeModalCleanly,
      exportFormat,
      exportFps,
      exportQuality,
      includeCutPulseWatermark,
      musicTrack,
      openModalWithHistory,
      showToast,
      triggerFileDownload,
      videoSource,
    ]
  );

  const handleBatchExportClips = useCallback(
    async (
      clipsToExport: VideoClip[],
      qualityOverride?: ExportQualityKey,
      fpsOverride?: ExportFps
    ) => {
      if (!videoSource || clipsToExport.length === 0) return;
      if (clipsToExport.length === 1) {
        await handleExportClip(
          qualityOverride ?? exportQuality,
          fpsOverride ?? exportFps,
          clipsToExport[0],
          'mp4'
        );
        return;
      }

      if (exportAbortRef.current) {
        showToast('An export is already in progress — cancel it first or wait for it to finish.');
        return;
      }

      const quality = qualityOverride ?? exportQuality;
      const fps = fpsOverride ?? exportFps;
      lastBatchClipsRef.current = clipsToExport;

      if (videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
        musicAudioRef.current?.pause();
        setIsPlaying(false);
      }

      const initialItems: BatchExportClipItem[] = clipsToExport.map((c) => ({
        clipId: c.id,
        clipTitle: c.title,
        status: 'queued',
        progress: 0,
      }));

      openModalWithHistory('export');
      setExportJob((prev) => {
        if (prev?.downloadUrl?.startsWith('blob:')) {
          URL.revokeObjectURL(prev.downloadUrl);
        }
        prev?.batchItems?.forEach((item) => {
          if (item.downloadUrl?.startsWith('blob:') && item.downloadUrl !== prev.downloadUrl) {
            URL.revokeObjectURL(item.downloadUrl);
          }
        });
        return {
          clipId: clipsToExport[0].id,
          clipTitle: `Batch Export (${clipsToExport.length} clips)`,
          aspectRatio: clipsToExport[0].style.aspectRatio,
          quality,
          fps,
          format: 'mp4',
          stage: 'rendering',
          progress: 1,
          batchItems: initialItems,
          batchCurrentIndex: 0,
        };
      });

      setExportError(null);
      setExportProgress(1);
      const controller = new AbortController();
      exportAbortRef.current = controller;

      const total = clipsToExport.length;
      let readyCount = 0;
      let firstReadyUrl: string | undefined;
      let firstReadyName: string | undefined;

      try {
        for (let i = 0; i < total; i++) {
          if (controller.signal.aborted) {
            throw new Error('Export cancelled.');
          }
          const clip = clipsToExport[i];
          setExportingClipId(clip.id);
          setExportJob((prev) => {
            if (!prev?.batchItems) return prev;
            const nextItems = prev.batchItems.map((it, idx) =>
              idx === i ? { ...it, status: 'rendering' as const, progress: 2 } : it
            );
            return {
              ...prev,
              clipId: clip.id,
              aspectRatio: clip.style.aspectRatio,
              stage: 'rendering',
              batchCurrentIndex: i,
              batchItems: nextItems,
            };
          });

          try {
            const result = await exportClipAsVideo({
              videoUrl: videoSource.url,
              musicTrack,
              clip,
              quality,
              fps,
              includeCutPulseWatermark,
              onProgress: (pct) => {
                const overall = Math.max(1, Math.min(99, Math.round(((i + pct / 100) / total) * 100)));
                setExportProgress(overall);
                setExportJob((prev) => {
                  if (!prev?.batchItems) return prev;
                  const nextItems = prev.batchItems.map((it, idx) =>
                    idx === i ? { ...it, progress: pct } : it
                  );
                  return {
                    ...prev,
                    progress: overall,
                    batchItems: nextItems,
                  };
                });
              },
              onStage: (stage) => {
                setExportJob((prev) => (prev ? { ...prev, stage } : prev));
              },
              signal: controller.signal,
            });

            const dlUrl = URL.createObjectURL(result.blob);
            readyCount += 1;
            if (!firstReadyUrl) {
              firstReadyUrl = dlUrl;
              firstReadyName = result.fileName;
            }

            setExportJob((prev) => {
              if (!prev?.batchItems) return prev;
              const nextItems = prev.batchItems.map((it, idx) =>
                idx === i
                  ? {
                      ...it,
                      status: 'ready' as const,
                      progress: 100,
                      downloadUrl: dlUrl,
                      fileName: result.fileName,
                      sizeBytes: result.sizeBytes,
                      width: result.width,
                      height: result.height,
                    }
                  : it
              );
              return {
                ...prev,
                batchItems: nextItems,
              };
            });

            // Trigger each completed clip download cleanly with breathing room for mobile browsers
            triggerFileDownload(dlUrl, result.fileName);
            if (i < total - 1 && !controller.signal.aborted) {
              await new Promise((resolve) => window.setTimeout(resolve, 420));
            }
          } catch (clipErr) {
            if (
              controller.signal.aborted ||
              (clipErr instanceof Error && clipErr.message === 'Export cancelled.')
            ) {
              throw new Error('Export cancelled.');
            }
            const errMsg =
              clipErr instanceof Error ? clipErr.message : 'Failed to render this clip.';
            setExportJob((prev) => {
              if (!prev?.batchItems) return prev;
              const nextItems = prev.batchItems.map((it, idx) =>
                idx === i
                  ? { ...it, status: 'error' as const, errorMessage: errMsg }
                  : it
              );
              return { ...prev, batchItems: nextItems };
            });
          }
        }

        if (readyCount > 0) {
          setExportJob((prev) =>
            prev
              ? {
                  ...prev,
                  stage: 'ready',
                  progress: 100,
                  downloadUrl: firstReadyUrl,
                  fileName: firstReadyName,
                }
              : null
          );
          showToast(
            `Exported ${readyCount} of ${total} clips (${EXPORT_QUALITY_PRESETS[quality].shortLabel} · ${fps}fps)`
          );
        } else {
          const msg = 'Could not export the selected clips. Try 720p or 30fps on mobile devices.';
          setExportError(msg);
          setExportJob((prev) => (prev ? { ...prev, stage: 'error', errorMessage: msg } : null));
        }
      } catch (err) {
        if (err instanceof Error && err.message === 'Export cancelled.') {
          closeModalCleanly('export');
          showToast('Batch export cancelled');
        } else {
          const msg = err instanceof Error ? err.message : 'Batch export failed.';
          setExportError(msg);
          setExportJob((prev) => (prev ? { ...prev, stage: 'error', errorMessage: msg } : null));
        }
      } finally {
        exportAbortRef.current = null;
        setExportingClipId(null);
        setExportProgress(null);
      }
    },
    [
      closeModalCleanly,
      exportFps,
      exportQuality,
      handleExportClip,
      includeCutPulseWatermark,
      musicTrack,
      openModalWithHistory,
      showToast,
      triggerFileDownload,
      videoSource,
    ]
  );

  const handleDownloadAllBatch = useCallback(() => {
    const items = exportJobRef.current?.batchItems?.filter(
      (it) => it.status === 'ready' && it.downloadUrl && it.fileName
    );
    if (!items || items.length === 0) return;
    items.forEach((item, idx) => {
      window.setTimeout(() => {
        if (item.downloadUrl && item.fileName) {
          triggerFileDownload(item.downloadUrl, item.fileName);
        }
      }, idx * 450);
    });
    showToast(`Saving ${items.length} clips to your device...`);
  }, [showToast, triggerFileDownload]);

  const handleCancelExport = () => {
    exportAbortRef.current?.abort();
  };

  const handleResetProject = () => {
    analysisAbortRef.current?.abort();
    if (videoRef.current) videoRef.current.pause();
    if (musicAudioRef.current) musicAudioRef.current.pause();
    setIsPlaying(false);
    setIsAnalyzing(false);
    setUploadProgress(null);
    setVideoSource(null);
    setMusicTrack((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return null;
    });
    setClips([]);
    setPastClips([]);
    setFutureClips([]);
    setActiveClipId(null);
    setStills([]);
    setFilmstrip([]);
    setAnalysisError(null);
    setExportError(null);
    viewHistoryRef.current = ['studio'];
    viewRef.current = 'studio';
    setView('studio');
    syncCanGoBack();
  };

  const togglePlatform = (platform: PlatformTarget) => {
    setSelectedPlatforms((prev) =>
      prev.includes(platform)
        ? prev.length > 1
          ? prev.filter((p) => p !== platform)
          : prev
        : [...prev, platform]
    );
  };

  // Render Google Play Store Legal Compliance Pages directly on /privacy, /terms, /delete-account
  const legalRoute = getLegalRoute(pathname);
  if (legalRoute) {
    return (
      <LegalCompliancePages
        route={legalRoute}
        currentUser={authUser}
        hasStudioAccess={hasStudioAccess}
        onNavigate={navigatePath}
        onAccountDeleted={() => {
          setAccountProfile(null);
          handleResetProject();
          showToast('CutPulse account permanently deleted');
        }}
      />
    );
  }

  // Wait for Firebase Auth + Firestore profile verification before showing Studio or Gate
  if (!authResolved) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#0B0D12] px-6 text-[#F1F5F9]">
        <CutPulseLogo variant="navbar" />
        <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
          <Loader2 className="h-4 w-4 animate-spin text-[#A3F01C]" />
          <span>Checking account session...</span>
        </div>
      </div>
    );
  }

  // Welcome & Optional Account Entry — bypassed automatically in installed app mode, guest studio, or Developer/Admin
  if (!hasStudioAccess) {
    return (
      <>
        <AuthGate
          authUser={authUser}
          languageCode={languageCode}
          onAuthenticated={(syncedProfile) => {
            setAccountProfile(syncedProfile);
            if (syncedProfile.preferredLanguage && syncedProfile.preferredLanguage.length >= 2) {
              setLanguageCode(syncedProfile.preferredLanguage);
            }
          }}
          onDeveloperAuthenticated={(devUser) => {
            setAuthUser(devUser);
            setServerDeveloperAccess(true);
            setAuthResolved(true);
          }}
          onContinueAsGuest={(launchDemo) => {
            try {
              localStorage.setItem(GUEST_ACCESS_KEY, '1');
            } catch {
              // ignore storage restrictions
            }
            setGuestAccess(true);
            if (launchDemo) {
              showToast('Opening interactive demo studio...');
              requestAnimationFrame(() => {
                void handleGenerateDemoVideo();
              });
            } else {
              showToast('Entered Offline Guest Studio — drop or pick any video');
            }
          }}
          onSignedOut={() => {
            setAccountProfile(null);
            setAuthClaims(null);
            setServerDeveloperAccess(null);
            handleResetProject();
          }}
          onNavigateLegal={(path) => navigatePath(path)}
          onToast={showToast}
        />
        {toastMessage && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-5 z-50 rounded-lg border border-white/15 bg-[#171C28] px-4 py-2.5 text-xs font-medium text-white shadow-xl"
          >
            {toastMessage}
          </div>
        )}
      </>
    );
  }

  const activeRotation = activeClip?.style.rotation ?? 0;
  const rawW = videoSource?.width || 1280;
  const rawH = videoSource?.height || 720;
  const effW = activeRotation === 90 || activeRotation === 270 ? rawH : rawW;
  const effH = activeRotation === 90 || activeRotation === 270 ? rawW : rawH;
  const activeDims = getAspectDimensions(activeClip?.style.aspectRatio ?? 'original', effW, effH);

  return (
    <div className="flex min-h-screen w-full max-w-full flex-col overflow-x-clip bg-[#0B0D12] text-[#F1F5F9]">
      {/* Persistent off-screen (non display:none!) video decoder so Android Chrome/Brave hardware-decodes frames on every seek & play */}
      {videoSource && (
        <video
          ref={videoRef}
          src={videoSource.url}
          playsInline
          preload="auto"
          onLoadedData={() => renderCurrentCanvasFrame()}
          onCanPlay={() => renderCurrentCanvasFrame()}
          onPlaying={() => {
            setIsPlaying(true);
            renderCurrentCanvasFrame();
          }}
          onPause={() => setIsPlaying(false)}
          onSeeked={() => renderCurrentCanvasFrame()}
          onTimeUpdate={() => {
            if (videoRef.current) {
              setCurrentTime(videoRef.current.currentTime);
            }
            renderCurrentCanvasFrame();
          }}
          onEnded={() => {
            musicAudioRef.current?.pause();
            setIsPlaying(false);
          }}
          className="pointer-events-none fixed left-0 top-0 -z-10 h-0.5 w-0.5 opacity-[0.001]"
        />
      )}
      {musicTrack && <audio ref={musicAudioRef} src={musicTrack.url} preload="auto" className="hidden" />}

      {/* Minimal-permission standard system file picker */}
      <input
        ref={headerFileInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) loadVideoFile(file);
          e.target.value = '';
        }}
      />

      {/* Top Bar */}
      <header className="sticky top-0 z-30 flex h-14 w-full min-w-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-[#0B0D12]/95 px-3 sm:gap-4 sm:px-6 backdrop-blur">
        {/* Zone 1: Mobile In-App Back + Logo */}
        <div className="flex items-center gap-1.5 shrink-0">
          {canGoBack && (
            <button
              type="button"
              onClick={handleGoBack}
              aria-label="Go back to previous screen"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-[#141822] text-[#A3F01C] transition-transform active:scale-95 md:hidden"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => navigateView('studio')}
            className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A3F01C] shrink-0"
            aria-label="CutPulse home"
          >
            <CutPulseLogo variant="navbar" />
          </button>
        </div>

        {/* Zone 2: Navigation */}
        <nav aria-label="Workspace navigation" className="hidden items-center gap-6 md:flex">
          <button
            type="button"
            onClick={() => navigateView('studio')}
            className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              view === 'studio' ? 'text-white' : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            {t.navStudio}
          </button>
          {videoSource && (
            <button
              type="button"
              onClick={() => navigateView('clips')}
              className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                view === 'clips' ? 'text-white' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              Cut Clips{clips.length > 0 ? ` (${clips.length})` : ''}
            </button>
          )}
          <button
            type="button"
            onClick={() => navigateView('publishing')}
            className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              view === 'publishing' ? 'text-white' : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            {t.navPublishingKit}
          </button>
          <button
            type="button"
            data-tour="nav-stills"
            onClick={() => navigateView('stills')}
            className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              view === 'stills' ? 'text-white' : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            {t.navCapturedStills}
            {stills.length > 0 ? ` (${stills.length})` : ''}
          </button>
          {videoSource && (
            <button
              type="button"
              onClick={handleResetProject}
              className="text-sm font-medium text-[#94A3B8] transition-colors hover:text-white whitespace-nowrap shrink-0"
            >
              {t.navNewVideo}
            </button>
          )}
        </nav>

        {/* Zone 3: Quick Export Resolution + Primary Action + Share + Guide + Account */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {videoSource && activeClip ? (
            <>
              <select
                data-tour="header-quality"
                aria-label="Export resolution"
                value={exportQuality}
                onChange={(e) => setExportQuality(e.target.value as ExportQualityKey)}
                className="hidden h-8 rounded-lg border border-white/12 bg-[#141822] px-2 font-mono text-[11px] font-medium text-white focus:border-[#A3F01C] focus:outline-none sm:block"
              >
                {(['480p', '720p', '1080p', '2k'] as ExportQualityKey[]).map((q) => (
                  <option key={q} value={q}>
                    {EXPORT_QUALITY_PRESETS[q].shortLabel}
                  </option>
                ))}
              </select>
              <button
                type="button"
                data-tour="export-action"
                disabled={exportProgress !== null}
                onClick={() => handleExportClip(exportQuality, exportFps, activeClip, exportFormat)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#A3F01C] px-2.5 sm:px-3.5 text-xs font-semibold text-[#0B0D12] transition-colors hover:bg-[#B8FF2C] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="sm:hidden">
                  {exportProgress !== null ? `${exportProgress}%` : 'Export'}
                </span>
                <span className="hidden sm:inline">
                  {exportProgress !== null
                    ? `${t.exportingLabel} ${exportProgress}%`
                    : `${t.ctaExportClip} (${EXPORT_QUALITY_PRESETS[exportQuality].shortLabel})`}
                </span>
              </button>
            </>
          ) : (
            <button
              type="button"
              data-tour="header-upload"
              onClick={() => headerFileInputRef.current?.click()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#A3F01C] px-2.5 sm:px-3.5 text-xs font-semibold text-[#0B0D12] transition-colors hover:bg-[#B8FF2C] whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5" />
              <span className="sm:hidden">Upload</span>
              <span className="hidden sm:inline">{t.ctaUploadVideo}</span>
            </button>
          )}

          {/* In-App PWA Install Prompt (auto-hides once installed/standalone) */}
          <PWAInstallButton />

          {/* One-Click Share CutPulse Button */}
          <button
            type="button"
            onClick={handleShareApp}
            title="Share CutPulse"
            aria-label="Share App"
            className="inline-flex h-8 w-8 lg:w-auto items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-[#141822] lg:px-2.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#8B5CF6]/50 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Share2 className="h-3.5 w-3.5 text-[#8B5CF6]" />
            <span className="hidden lg:inline">Share App</span>
          </button>

          {/* How to Use / Replay Onboarding Guide (?) Button */}
          <button
            type="button"
            onClick={handleReplayGuide}
            title="How to Use / Replay Guide"
            aria-label="How to Use / Replay Guide"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-[#141822] text-[#94A3B8] transition-colors hover:border-[#A3E635]/50 hover:text-[#A3E635] shrink-0 cursor-pointer"
          >
            <HelpCircle className="h-4 w-4" />
          </button>

          {/* Subtle Developer / Admin Unlimited Mode Indicator (visible ONLY to verified developer) */}
          {isAdmin && (
            <span
              title="Developer / Admin Bypass Active: unlimited usage, no watermark, no onboarding/terms gates"
              className="hidden items-center rounded-md border border-[#A3E635]/40 bg-[#A3E635]/12 px-2 py-1 font-mono text-[10px] font-semibold tracking-wider text-[#A3E635] whitespace-nowrap shrink-0 sm:inline-flex"
            >
              DEV / UNLIMITED
            </span>
          )}

          {/* Create Account / Signed-In Profile Button */}
          <button
            type="button"
            onClick={() => openModalWithHistory('account')}
            aria-label={authUser ? 'Open account profile' : 'Create account'}
            className="inline-flex h-8 w-8 sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-[#141822] sm:px-3 text-xs font-medium text-white transition-colors hover:border-white/25 whitespace-nowrap shrink-0"
          >
            {authUser && (accountProfile?.photoURL || authUser.photoURL) ? (
              <img
                src={accountProfile?.photoURL || authUser.photoURL || ''}
                alt=""
                referrerPolicy="no-referrer"
                className="h-4 w-4 rounded-full object-cover"
              />
            ) : (
              <UserIcon className="h-3.5 w-3.5 text-[#A3F01C]" />
            )}
            <span className="hidden max-w-[100px] truncate sm:inline">
              {authUser
                ? accountProfile?.displayName || authUser.displayName || 'Profile'
                : 'Create Account'}
            </span>
          </button>
        </div>
      </header>

      {/* Offline On-Device Mode Notice (only visible when device has no internet) */}
      {isOffline && (
        <div className="flex items-center justify-center gap-2 border-b border-[#A3F01C]/20 bg-[#121821] px-4 py-1.5 text-[11px] font-medium text-[#CBD5E1]">
          <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#A3F01C]" />
          <span>Offline Studio Active — local AI clipping, editing &amp; 30/60 FPS export work without internet.</span>
        </div>
      )}

      {/* Main Workspace Area */}
      <main className="flex flex-1 flex-col pb-[76px] md:pb-0">
        {view === 'clips' ? (
          <ClipsGalleryView
            videoUrl={videoSource?.url ?? null}
            clips={clips}
            activeClipId={activeClip?.id ?? null}
            exportQuality={exportQuality}
            exportFps={exportFps}
            isAnalyzing={isAnalyzing}
            analysisPhase={analysisPhase}
            exportingClipId={exportingClipId}
            exportProgress={exportProgress}
            onChangeExportQuality={setExportQuality}
            onChangeExportFps={setExportFps}
            onSelectClipOnly={(clipId) => {
              handleSelectClip(clipId);
              const picked = clips.find((c) => c.id === clipId);
              if (picked) showToast(`Selected clip: ${picked.title}`);
            }}
            onSelectAndEditClip={(clipId) => {
              handleSelectClip(clipId);
              navigateView('studio');
            }}
            onExportSpecificClip={(clip) =>
              handleExportClip(exportQuality, exportFps, clip, 'mp4')
            }
            onBatchExportClips={(selectedList) =>
              handleBatchExportClips(selectedList, exportQuality, exportFps)
            }
            onDeleteClip={handleDeleteClip}
            onAddCustomClip={() => {
              handleAddCustomClip();
              navigateView('studio');
            }}
            onReanalyze={() => {
              if (videoSource) runAiAnalysis(videoSource);
            }}
            onOpenStudio={() => navigateView('studio')}
          />
        ) : view === 'publishing' ? (
          <PublishingKitView
            t={t}
            aiLanguage={aiLanguage}
            authUser={authUser}
            isDeveloper={isDeveloper}
            clips={clips}
            activeClip={activeClip}
            onSelectClip={handleSelectClip}
            onUpdatePublishingKit={(clipId, kit) =>
              handleUpdateClip(clipId, (prev) => ({ ...prev, publishingKit: kit }))
            }
            onApplyHookToVideo={(clipId, hookText) => {
              handleUpdateClip(clipId, (prev) => ({
                ...prev,
                style: { ...prev.style, showHookBanner: true, hookText },
              }));
              showToast('Applied hook banner to clip');
            }}
            onRequireSignIn={() => openModalWithHistory('account')}
            onGoToStudio={() => navigateView('studio')}
          />
        ) : view === 'stills' ? (
          <CapturedStillsView
            t={t}
            stills={stills}
            hasVideo={Boolean(videoSource)}
            onCaptureCurrentFrame={() => handleCaptureFrame('png')}
            onDeleteStill={(id) => setStills((prev) => prev.filter((s) => s.id !== id))}
            onClearAllStills={() => {
              setStills([]);
              showToast('Cleared all captured stills from browser memory');
            }}
            onGoToStudio={() => navigateView('studio')}
          />
        ) : !videoSource ? (
          <div className="flex flex-1 flex-col justify-between">
            <StudioIntake
              t={t}
              languageCode={languageCode}
              customLanguage={customLanguage}
              onLanguageCodeChange={handleLanguageChange}
              onCustomLanguageChange={setCustomLanguage}
              focusPrompt={focusPrompt}
              onFocusPromptChange={setFocusPrompt}
              selectedPlatforms={selectedPlatforms}
              onTogglePlatform={togglePlatform}
              clipCount={clipCount}
              onClipCountChange={handleClipCountChange}
              minClipDuration={minClipDuration}
              maxClipDuration={maxClipDuration}
              onMinClipDurationChange={setMinClipDuration}
              onMaxClipDurationChange={setMaxClipDuration}
              autoEditOptions={autoEditOptions}
              onChangeAutoEditOptions={setAutoEditOptions}
              onSelectVideoFile={(file) => loadVideoFile(file)}
              onLoadVideoUrl={handleLoadVideoUrl}
              isLoadingUrl={isLoadingUrl}
              onGenerateDemoVideo={handleGenerateDemoVideo}
              demoProgress={demoProgress}
              errorMessage={intakeError}
              isDeveloper={isDeveloper}
            />
            {/* Clean Legal, Feedback & Guide Footer (hidden inside installed Android/Capacitor app; accessible via Account tab) */}
            {!isNativeApp && (
              <footer className="border-t border-white/[0.06] px-6 py-4 text-center text-xs text-[#64748B]">
                <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-center gap-4">
                  <span>CutPulse Studio</span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={handleReplayGuide}
                    className="inline-flex items-center gap-1 hover:text-[#A3E635] hover:underline cursor-pointer"
                  >
                    <HelpCircle className="h-3 w-3" />
                    <span>How to Use</span>
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => openModalWithHistory('feedback')}
                    className="inline-flex items-center gap-1 hover:text-white hover:underline cursor-pointer"
                  >
                    <MessageSquare className="h-3 w-3" />
                    <span>Feedback / Request Feature</span>
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => navigatePath('/privacy')}
                    className="hover:text-white hover:underline"
                  >
                    Privacy Policy
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => navigatePath('/terms')}
                    className="hover:text-white hover:underline"
                  >
                    Terms of Service
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => navigatePath('/delete-account')}
                    className="hover:text-white hover:underline"
                  >
                    Account & Data Deletion
                  </button>
                </div>
              </footer>
            )}
          </div>
        ) : (
          /* Active 3-Pane Pro Video Editing Studio */
          <div className="flex flex-1 flex-col lg:h-[calc(100vh-56px)] lg:flex-row lg:overflow-hidden">
            {/* Left Pane: AI Moments & Clips List */}
            <ClipsSidebar
              t={t}
              clips={clips}
              activeClipId={activeClip?.id ?? null}
              isAnalyzing={isAnalyzing}
              analysisPhase={analysisPhase}
              analysisError={analysisError}
              focusPrompt={focusPrompt}
              clipCount={clipCount}
              minClipDuration={minClipDuration}
              maxClipDuration={maxClipDuration}
              onFocusPromptChange={setFocusPrompt}
              onClipCountChange={handleClipCountChange}
              onMinClipDurationChange={setMinClipDuration}
              onMaxClipDurationChange={setMaxClipDuration}
              onSelectClip={handleSelectClip}
              onDeleteClip={handleDeleteClip}
              onAddCustomClip={handleAddCustomClip}
              onReanalyze={() => runAiAnalysis(videoSource)}
              onOpenAllClips={() => navigateView('clips')}
              isDeveloper={isDeveloper}
            />

            {/* Center Pane: Live WYSIWYG Canvas Monitor + NLE Timeline */}
            <section
              ref={monitorSectionRef}
              className="flex min-w-0 flex-1 flex-col bg-[#090B10]"
            >
              {/* Quiet Context, Quick Ratio Switcher, 30/60 FPS Toggle & Language Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2 text-xs text-[#94A3B8]">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="max-w-[140px] truncate font-medium text-[#E2E8F0] sm:max-w-[210px]">
                    {videoSource.name}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums whitespace-nowrap">
                    {videoSource.width}×{videoSource.height}
                  </span>
                </div>

                {activeClip && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <div className="flex items-center gap-0.5 rounded-md border border-white/10 bg-[#131720] p-0.5">
                      {(
                        [
                          { id: 'original', label: 'Original' },
                          { id: '9:16', label: '9:16' },
                          { id: '4:5', label: '4:5' },
                          { id: '1:1', label: '1:1' },
                          { id: '16:9', label: '16:9' },
                        ] as Array<{ id: AspectRatioKey; label: string }>
                      ).map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() =>
                            handleUpdateClip(activeClip.id, (prev) => ({
                              ...prev,
                              style: {
                                ...prev.style,
                                aspectRatio: r.id,
                                ...(prev.style.fitMode !== 'cover'
                                  ? { zoom: 1, panX: 0, panY: 0 }
                                  : {}),
                              },
                            }))
                          }
                          className={`rounded px-2 py-0.5 font-mono text-[11px] font-medium transition-colors whitespace-nowrap ${
                            activeClip.style.aspectRatio === r.id
                              ? 'bg-[#A3F01C] font-semibold text-[#0B0D12]'
                              : 'text-[#94A3B8] hover:text-white'
                          }`}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>

                    {/* Quick 30 FPS / 60 FPS Toggle visible on mobile & desktop */}
                    <div
                      role="group"
                      aria-label="Export frame rate"
                      className="inline-flex items-center rounded-md border border-white/10 bg-[#131720] p-0.5"
                    >
                      {([30, 60] as ExportFps[]).map((fps) => (
                        <button
                          key={fps}
                          type="button"
                          onClick={() => setExportFps(fps)}
                          className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold transition-colors whitespace-nowrap ${
                            exportFps === fps
                              ? 'bg-[#A3F01C] text-[#0B0D12]'
                              : 'text-[#94A3B8] hover:text-white'
                          }`}
                        >
                          {fps}fps
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <Globe className="h-3.5 w-3.5 shrink-0 text-[#A3F01C]" />
                  <select
                    aria-label={t.languageLabel}
                    value={languageCode}
                    onChange={(e) => handleLanguageChange(e.target.value)}
                    className="rounded border border-white/10 bg-[#131720] px-2 py-1 text-[11px] font-medium text-white focus:border-[#A3F01C] focus:outline-none"
                  >
                    {SUPPORTED_LANGUAGES.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.nativeName}
                      </option>
                    ))}
                  </select>
                  {languageCode === 'custom' && (
                    <input
                      type="text"
                      value={customLanguage}
                      onChange={(e) => setCustomLanguage(e.target.value)}
                      placeholder="Language"
                      className="w-24 rounded border border-white/10 bg-[#131720] px-2 py-1 text-[11px] text-white placeholder-[#64748B] focus:border-[#A3F01C] focus:outline-none"
                    />
                  )}
                </div>
              </div>

              {/* Centered Canvas Monitor Viewport */}
              <div className="relative flex min-h-[280px] flex-1 items-center justify-center overflow-hidden p-4 sm:min-h-[360px] sm:p-5">
                <div
                  onClick={togglePlay}
                  role="button"
                  tabIndex={0}
                  aria-label={isPlaying ? t.pauseClip : t.playClip}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') togglePlay();
                  }}
                  className="group relative flex max-h-full max-w-full cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-black shadow-2xl"
                  style={{
                    aspectRatio: `${activeDims.width} / ${activeDims.height}`,
                    height: activeDims.height > activeDims.width ? 'min(100%, 56vh)' : 'auto',
                    width: activeDims.width >= activeDims.height ? 'min(100%, 760px)' : 'auto',
                    maxHeight: 'calc(100vh - 285px)',
                  }}
                >
                  <canvas ref={canvasRef} className="block h-full w-full object-contain" />

                  {!isPlaying && !isAnalyzing && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/15 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur">
                        <Play className="ml-0.5 h-5 w-5" />
                      </div>
                    </div>
                  )}

                  {/* Upload Percentage & AI Analysis Overlay */}
                  {isAnalyzing && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute inset-0 flex flex-col items-center justify-center bg-[#0B0D12]/85 px-6 text-center backdrop-blur-xs"
                    >
                      <Sparkles className="h-6 w-6 animate-pulse text-[#A3F01C]" />
                      <p className="mt-3 text-sm font-semibold text-white">
                        {analysisPhase || 'Analyzing video moments...'}
                      </p>

                      {uploadProgress !== null && (
                        <div className="mt-3 w-full max-w-xs space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[#94A3B8]">
                              {uploadProgress < 92
                                ? 'Scanning locally in browser'
                                : 'Building highlight cuts'}
                            </span>
                            <span className="font-mono font-bold tabular-nums text-[#A3F01C]">
                              {uploadProgress}%
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
                            <div
                              style={{ width: `${uploadProgress}%` }}
                              className="h-full bg-[#A3F01C] transition-all duration-150"
                            />
                          </div>
                        </div>
                      )}

                      <p className="mt-2 max-w-xs text-xs text-[#94A3B8]">
                        Detecting {clipCount} clips ({minClipDuration}–{maxClipDuration}s) 100% locally on your device.
                      </p>
                      <button
                        type="button"
                        onClick={cancelAiAnalysis}
                        className="mt-4 rounded-md border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/20"
                      >
                        {t.cancelAndCut}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Bottom NLE Timeline & Transport */}
              <VideoTimeline
                t={t}
                duration={videoSource.duration}
                currentTime={currentTime}
                isPlaying={isPlaying}
                isMuted={isMuted}
                loopClip={loopClip}
                showCaptions={activeClip?.style.showCaptions ?? true}
                playbackRate={activeClip?.style.playbackRate ?? 1}
                isReversed={activeClip?.style.reverse ?? false}
                canUndo={pastClips.length > 0}
                canRedo={futureClips.length > 0}
                clips={clips}
                activeClip={activeClip}
                filmstrip={filmstrip}
                onTogglePlay={togglePlay}
                onJumpToClipStart={() => seekTo(activeClip?.startTime ?? 0)}
                onStepFrame={handleStepFrame}
                onToggleMute={() => setIsMuted((m) => !m)}
                onToggleLoop={() => setLoopClip((l) => !l)}
                onToggleCaptions={() => {
                  if (!activeClip) return;
                  handleUpdateClip(activeClip.id, (prev) => ({
                    ...prev,
                    style: { ...prev.style, showCaptions: !prev.style.showCaptions },
                  }));
                }}
                onChangePlaybackRate={(rate) => {
                  if (!activeClip) return;
                  handleUpdateClip(activeClip.id, (prev) => ({
                    ...prev,
                    style: { ...prev.style, playbackRate: rate },
                  }));
                }}
                onToggleReverse={() => {
                  if (!activeClip) return;
                  handleUpdateClip(activeClip.id, (prev) => ({
                    ...prev,
                    style: { ...prev.style, reverse: !prev.style.reverse },
                  }));
                }}
                onUndo={handleUndo}
                onRedo={handleRedo}
                onSplitClipAtPlayhead={handleSplitClipAtPlayhead}
                onDuplicateClip={handleDuplicateClip}
                onSeek={seekTo}
                onSelectClip={handleSelectClip}
                onUpdateClipRange={handleUpdateClipRange}
                onCaptureFrame={() => handleCaptureFrame('png')}
                onAddCustomClipAtPlayhead={handleAddCustomClip}
              />
            </section>

            {/* Right Pane: 5-Tab Pro Inspector */}
            <InspectorPanel
              t={t}
              clip={activeClip}
              sourceWidth={videoSource.width}
              sourceHeight={videoSource.height}
              sourceSizeBytes={videoSource.sizeBytes}
              musicTrack={musicTrack}
              exportQuality={exportQuality}
              exportFps={exportFps}
              exportFormat={exportFormat}
              includeCutPulseWatermark={includeCutPulseWatermark}
              exportProgress={exportProgress}
              exportError={exportError}
              onSelectMusicFile={handleSelectMusicFile}
              onRemoveMusicTrack={handleRemoveMusicTrack}
              onChangeExportQuality={setExportQuality}
              onChangeExportFps={setExportFps}
              onChangeExportFormat={setExportFormat}
              onToggleCutPulseWatermark={setIncludeCutPulseWatermark}
              onUpdateClip={handleUpdateClip}
              onApplyStyleToAll={handleApplyStyleToAll}
              onExportClip={(q, fps, fmt) => handleExportClip(q, fps, activeClip ?? undefined, fmt)}
              onCancelExport={handleCancelExport}
              onCaptureFrame={handleCaptureFrame}
              onDownloadSrt={handleDownloadSrt}
              isDeveloper={isDeveloper}
            />
          </div>
        )}
      </main>

      {/* Account Creation / Profile & Delete Account Modal */}
      <AccountModal
        open={accountModalOpen}
        user={authUser}
        profile={accountProfile}
        isDeveloper={isDeveloper}
        languageCode={languageCode}
        onClose={() => closeModalCleanly('account')}
        onProfileUpdated={(nextProfile) => {
          setAccountProfile(nextProfile);
          if (!nextProfile) {
            setAuthClaims(null);
            setServerDeveloperAccess(null);
            setOnboardingOpen(false);
            handleResetProject();
          }
        }}
        onNavigateLegal={(path) => navigatePath(path)}
        onOpenFeedback={() => openModalWithHistory('feedback')}
        onReplayGuide={handleReplayGuide}
        onToast={showToast}
      />

      {/* Quick Feedback & Feature Request Modal */}
      <FeedbackModal
        open={feedbackModalOpen}
        userEmail={authUser?.email}
        onClose={() => closeModalCleanly('feedback')}
        onToast={showToast}
      />

      {/* First-Time 4-Step Interactive Onboarding Guide */}
      <OnboardingTour
        open={onboardingOpen}
        stepIndex={onboardingStep}
        onStepChange={setOnboardingStep}
        onComplete={handleCompleteOrSkipTour}
        onSkip={handleCompleteOrSkipTour}
      />

      {/* Managed Export & Playable MP4/MP3 Verification Modal */}
      <ExportManagerModal
        job={exportJob}
        onCancel={handleCancelExport}
        onClose={closeExportModal}
        onShareApp={handleShareApp}
        onCopyCaptionToast={showToast}
        onDownloadAllBatch={handleDownloadAllBatch}
        onRetry={(qualityOverride) => {
          if (!exportJob) return;
          const nextQuality = qualityOverride ?? exportJob.quality;
          if (qualityOverride) setExportQuality(qualityOverride);
          if (exportJob.batchItems && exportJob.batchItems.length > 1) {
            const batchList = lastBatchClipsRef.current.length > 0 ? lastBatchClipsRef.current : clips;
            handleBatchExportClips(batchList, nextQuality, exportJob.fps);
            return;
          }
          const retryClip = clips.find((c) => c.id === exportJob.clipId) ?? activeClip;
          if (retryClip) {
            handleExportClip(nextQuality, exportJob.fps, retryClip, exportJob.format);
          }
        }}
      />

      {/* Native-Style Mobile Bottom Tab Navigation */}
      <MobileBottomNav
        activeView={view}
        hasVideo={Boolean(videoSource)}
        clipsCount={clips.length}
        stillsCount={stills.length}
        isSignedIn={Boolean(authUser)}
        onSelectView={(nextTab) => {
          if (nextTab === 'clips' && !videoSource) {
            showToast('Pick a video or tap Try Demo to generate clips');
            navigateView('studio');
            return;
          }
          navigateView(nextTab);
        }}
        onOpenAccount={() => openModalWithHistory('account')}
      />

      {/* Quiet Toast Feedback */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 right-4 left-4 z-50 mx-auto max-w-sm rounded-lg border border-white/15 bg-[#171C28] px-4 py-2.5 text-center text-xs font-medium text-white shadow-xl md:bottom-5 md:left-auto md:right-5 md:mx-0 md:text-left"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
