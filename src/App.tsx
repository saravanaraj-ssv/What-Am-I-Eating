import { useCallback, useEffect, useState } from 'react';
import { AppHeader } from './components/AppHeader';
import { CompareView } from './components/CompareView';
import { DebugLabView } from './components/DebugLabView';
import { EvaluationView } from './components/EvaluationView';
import { GeneticAwarenessView } from './components/GeneticAwarenessView';
import { HistoryView } from './components/HistoryView';
import { HomeView } from './components/HomeView';
import { OnboardingView } from './components/OnboardingView';
import { ProfileView } from './components/ProfileView';
import { ScannerView } from './components/ScannerView';
import { useSpeechFeedback } from './hooks/useSpeechFeedback';
import { analyzeFoodImage } from './lib/api';
import {
  buildAutoGraspSpokenMessage,
  evaluateFoodAgainstProfile,
  getConfidenceLabel,
} from './lib/nutritionEvaluator';
import { addEntryToTodayLog, clearTodayLog, getTodayTotals } from './lib/dailyLog';
import {
  clearAllLocalData,
  deleteProfileById,
  loadActiveProfileId,
  loadBasket,
  loadHistory,
  loadProfile,
  loadProfiles,
  saveActiveProfileId,
  saveBasket,
  saveHistory,
  saveProfile,
} from './lib/storage';
import {
  AppLanguage,
  AppScreen,
  FoodEvaluationRecord,
  HealthProfile,
  LookupResultItem,
} from './types/health';
import { DetectedFoodObject } from './vision/interactionTypes';

const DEFAULT_DEMO_PROFILE: HealthProfile = {
  name: 'Guest',
  age: 35,
  conditions: ['Heart health focus'],
  goals: ['Lower sodium intake', 'Balanced everyday eating'],
  allergies: [],
  dietaryPreferences: [],
  updatedAt: new Date().toISOString(),
};

export default function App() {
  const [profiles, setProfiles] = useState<HealthProfile[]>(() => loadProfiles());
  const [activeProfileId, setActiveProfileId] = useState<string>(() => {
    const savedId = loadActiveProfileId();
    const list = loadProfiles();
    if (savedId && list.some((p) => (p.id || 'primary') === savedId)) return savedId;
    return list[0]?.id || 'primary';
  });
  const [profile, setProfile] = useState<HealthProfile | null>(() => {
    const list = loadProfiles();
    const savedId = loadActiveProfileId();
    return (
      list.find((p) => (p.id || 'primary') === savedId) ??
      list[0] ??
      loadProfile()
    );
  });
  const [addingFamilyMember, setAddingFamilyMember] = useState(false);
  const [dailyTotals, setDailyTotals] = useState(() => getTodayTotals());
  const [history, setHistory] = useState<FoodEvaluationRecord[]>(() => loadHistory());
  const [basket, setBasket] = useState<LookupResultItem[]>(() => loadBasket());
  const [editingProfile, setEditingProfile] = useState(false);

  const [screen, setScreen] = useState<AppScreen>(() => {
    const existing = loadProfile();
    const params = new URLSearchParams(window.location.search);
    if (existing) return 'home';
    if (params.get('autostart') === '1') return 'home';
    return 'onboarding';
  });

  const [activeEvaluation, setActiveEvaluation] = useState<FoodEvaluationRecord | null>(null);
  const [previousScreen, setPreviousScreen] = useState<AppScreen>('home');

  // Visible live auto-grasp output state for Debug Lab (never silent!)
  const [autoEvaluating, setAutoEvaluating] = useState(false);
  const [autoError, setAutoError] = useState<string | null>(null);
  const [latestAutoResult, setLatestAutoResult] = useState<FoodEvaluationRecord | null>(null);

  const speech = useSpeechFeedback();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!profile && params.get('autostart') === '1') {
      saveProfile(DEFAULT_DEMO_PROFILE);
      setProfile(DEFAULT_DEMO_PROFILE);
      setScreen('home');
    }
  }, [profile]);

  const handleNavigate = useCallback(
    (next: AppScreen) => {
      speech.stop();
      setEditingProfile(false);
      setScreen(next);
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [speech],
  );

  const handleSaveProfile = useCallback(
    (saved: HealthProfile) => {
      const normalized: HealthProfile = {
        ...saved,
        id: addingFamilyMember
          ? `member-${Date.now()}`
          : saved.id || profile?.id || 'primary',
      };
      saveProfile(normalized);
      setProfiles(loadProfiles());
      setActiveProfileId(normalized.id!);
      setProfile(normalized);
      setAddingFamilyMember(false);
      setEditingProfile(false);
      setScreen(screen === 'onboarding' ? 'home' : 'profile');
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [addingFamilyMember, profile?.id, screen],
  );

  const handleSwitchProfile = useCallback(
    (memberId: string) => {
      const next = profiles.find((p) => (p.id || 'primary') === memberId);
      if (!next) return;
      saveActiveProfileId(memberId);
      setActiveProfileId(memberId);
      setProfile(next);
      speech.stop();
    },
    [profiles, speech],
  );

  const handleDeleteFamilyProfile = useCallback(
    (memberId: string) => {
      const remaining = deleteProfileById(memberId);
      setProfiles(remaining);
      if (remaining.length > 0) {
        const next = remaining[0];
        setActiveProfileId(next.id || 'primary');
        setProfile(next);
      }
    },
    [],
  );

  const handleLogMeal = useCallback(
    (entry: {
      productName: string;
      servingLabel: string;
      caloriesKcal: number;
      sugarsG: number;
      sodiumMg: number;
    }) => {
      setDailyTotals(addEntryToTodayLog(entry));
    },
    [],
  );

  const handleClearTodayLog = useCallback(() => {
    setDailyTotals(clearTodayLog());
  }, []);

  const handleEvaluationReady = useCallback(
    (record: FoodEvaluationRecord) => {
      setHistory((prev) => {
        const updated = [record, ...prev.filter((item) => item.id !== record.id)];
        saveHistory(updated);
        return updated;
      });
      setPreviousScreen('scanner');
      setActiveEvaluation(record);
      setScreen('evaluation');
      window.scrollTo({ top: 0, behavior: 'auto' });
      speech.speak(record.spokenMessage);
    },
    [speech],
  );

  const handleAutoRecordSaved = useCallback(
    (record: FoodEvaluationRecord) => {
      setHistory((prev) => {
        const updated = [record, ...prev.filter((item) => item.id !== record.id)];
        saveHistory(updated);
        return updated;
      });
      // Stay on the live scanner camera so the user can swap to the next food item
      // (e.g. apple -> 2s -> guava) without unmounting the video stream or ML models.
      speech.speak(record.spokenMessage, { fastLive: true });
    },
    [speech],
  );

  const handleDebugAutoGrasp = useCallback(
    async ({
      targetProduct,
      croppedImageDataUrl,
    }: {
      targetProduct: DetectedFoodObject | null;
      croppedImageDataUrl: string | null;
    }) => {
      const currentProfile = profile ?? DEFAULT_DEMO_PROFILE;
      setAutoError(null);

      const activeLang: AppLanguage = speech.language;
      if (!croppedImageDataUrl) {
        const msg =
          activeLang === 'ta'
            ? 'நேரடி கேமரா படம் கிடைக்கவில்லை. கேமராவைத் தொடங்கி உணவுப் பொருளைக் காட்டவும்.'
            : 'No live camera frame is available to identify. Start the camera, center the food item, and try again.';
        setAutoError(msg);
        speech.speak(msg, { fastLive: true });
        return;
      }

      const instantCue =
        activeLang === 'ta'
          ? targetProduct?.category === 'fruit'
            ? 'ஒரு நிமிடம், இந்த பழத்தை சரிபார்க்கிறேன்.'
            : targetProduct?.category === 'soft_drink_bottle' ||
                targetProduct?.category === 'beverage_container'
              ? 'ஒரு நிமிடம், இந்த பானத்தை சரிபார்க்கிறேன்.'
              : 'ஒரு நிமிடம், இதை சரிபார்க்கிறேன்.'
          : targetProduct?.category === 'fruit'
            ? 'Hold on, checking that fruit.'
            : targetProduct?.category === 'soft_drink_bottle' ||
                targetProduct?.category === 'beverage_container'
              ? 'Hold on, checking that drink.'
              : 'Hold on, checking that item.';

      speech.playChime();
      speech.speakInstant(instantCue);
      setAutoEvaluating(true);
      try {
        // Always let Gemini Vision inspect the cropped image directly rather than
        // trusting coarse COCO-SSD class names (which mislabel guava, pear, etc. as "apple").
        const result = await analyzeFoodImage({
          imageBase64: croppedImageDataUrl,
          mimeType: 'image/jpeg',
          profile: currentProfile,
          fastMode: true,
          language: activeLang,
        });

        const evalRecord = evaluateFoodAgainstProfile({
          id: `debug-auto-${Date.now()}`,
          createdAt: new Date().toISOString(),
          inputMode: 'auto_grasp',
          imagePreviewDataUrl:
            croppedImageDataUrl.length < 350_000 ? croppedImageDataUrl : null,
          product: result.product,
          nutrition: result.nutrition,
          provenance: result.provenance,
          profile: currentProfile,
          aiNote: result.aiNote,
          language: activeLang,
          voiceTone: speech.voiceTone,
          needsIngredientsPhoto: result.needsIngredientsPhoto,
          webSources: result.webSources,
        });

        const spoken = buildAutoGraspSpokenMessage(
          evalRecord,
          activeLang,
          speech.voiceTone,
          currentProfile.name,
        );
        const enriched: FoodEvaluationRecord = { ...evalRecord, spokenMessage: spoken };

        setLatestAutoResult(enriched);
        setHistory((prev) => {
          const next = [enriched, ...prev];
          saveHistory(next);
          return next;
        });
        speech.speak(spoken, { fastLive: true });
      } catch (err) {
        const rawErr = err instanceof Error ? err.message : 'Unable to identify product from frame.';
        const candidateNote = targetProduct
          ? ` Coarse local detector saw "${targetProduct.displayLabel}", which is not used for nutrition lookup to avoid wrong results.`
          : '';
        setAutoError(`${rawErr}${candidateNote}`);
        speech.speak(
          activeLang === 'ta'
            ? 'படத்திலிருந்து உணவுப் பொருளை உறுதிப்படுத்த முடியவில்லை. வெளிச்சமான இடத்தில் மீண்டும் காட்டவும்.'
            : 'I could not confirm that food product from the camera image. Please try again in brighter light or search by product name.',
          { fastLive: true },
        );
      } finally {
        setAutoEvaluating(false);
      }
    },
    [profile, speech],
  );

  const handleOpenEvaluation = useCallback(
    (record: FoodEvaluationRecord) => {
      speech.stop();
      setPreviousScreen(screen === 'history' ? 'history' : screen === 'debug' ? 'debug' : 'home');
      setActiveEvaluation(record);
      setScreen('evaluation');
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [screen, speech],
  );

  const handleDeleteHistoryItem = useCallback((id: string) => {
    setHistory((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      saveHistory(updated);
      return updated;
    });
  }, []);

  const handleClearHistory = useCallback(() => {
    setHistory([]);
    saveHistory([]);
  }, []);

  const handleUpdateFamilyHistory = useCallback(
    (nextFamilyHistory: string[]) => {
      setProfile((prev) => {
        const base = prev ?? DEFAULT_DEMO_PROFILE;
        const updated: HealthProfile = {
          ...base,
          familyHistory: nextFamilyHistory,
          updatedAt: new Date().toISOString(),
        };
        saveProfile(updated);
        return updated;
      });
    },
    [],
  );

  const handleClearAllData = useCallback(() => {
    speech.stop();
    clearAllLocalData();
    setProfile(null);
    setProfiles([]);
    setActiveProfileId('primary');
    setAddingFamilyMember(false);
    setDailyTotals(getTodayTotals());
    setHistory([]);
    setBasket([]);
    setActiveEvaluation(null);
    setLatestAutoResult(null);
    setEditingProfile(false);
    setScreen('onboarding');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [speech]);

  const handleAddToBasket = useCallback((item: LookupResultItem) => {
    setBasket((prev) => {
      const key = `${item.barcode}|${item.productName.toLowerCase()}`;
      if (prev.some((p) => `${p.barcode}|${p.productName.toLowerCase()}` === key)) return prev;
      if (prev.length >= 12) return prev;
      const next = [...prev, item];
      saveBasket(next);
      return next;
    });
  }, []);

  const handleReplaceBasket = useCallback((items: LookupResultItem[]) => {
    const trimmed = items.slice(0, 12);
    setBasket(trimmed);
    saveBasket(trimmed);
  }, []);

  const handleRemoveBasketItem = useCallback((index: number) => {
    setBasket((prev) => {
      const next = prev.filter((_, i) => i !== index);
      saveBasket(next);
      return next;
    });
  }, []);

  const handleClearBasket = useCallback(() => {
    setBasket([]);
    saveBasket([]);
  }, []);

  const handleEvaluateLookupFromBasket = useCallback(
    (item: LookupResultItem) => {
      const currentProfile = profile ?? DEFAULT_DEMO_PROFILE;
      const evaluation = evaluateFoodAgainstProfile({
        id: `compare-${Date.now()}`,
        createdAt: new Date().toISOString(),
        inputMode: 'lookup',
        imagePreviewDataUrl: null,
        product: {
          productName: item.productName,
          brand: item.brand,
          category: item.category,
          barcode: item.barcode || null,
          confidence: 1,
          confidenceLabel: getConfidenceLabel(1),
          ingredientsText: item.ingredientsText,
          detectedAllergens: item.allergens,
          nutritionLabelVisible: false,
        },
        nutrition: item.nutrition,
        provenance: item.hasCompleteMacros
          ? {
              source: 'verified_database',
              label: 'Verified database',
              databaseName: item.sourceName ?? 'Indian Food Reference',
              barcode: item.barcode || null,
              sourceUrl: item.sourceUrl,
              note: `Retrieved from ${item.sourceName ?? 'Indian Food Reference'}.`,
            }
          : {
              source: 'unavailable',
              label: 'Nutrition unavailable',
              databaseName: item.sourceName ?? null,
              barcode: item.barcode || null,
              sourceUrl: item.sourceUrl,
              note: 'Nutrition details unavailable.',
            },
        profile: currentProfile,
        language: speech.language,
        voiceTone: speech.voiceTone,
      });

      setHistory((prev) => {
        const updated = [evaluation, ...prev];
        saveHistory(updated);
        return updated;
      });
      setPreviousScreen('compare');
      setActiveEvaluation(evaluation);
      setScreen('evaluation');
      window.scrollTo({ top: 0, behavior: 'auto' });
      speech.speak(evaluation.spokenMessage);
    },
    [profile, speech],
  );

  const effectiveProfile = profile ?? DEFAULT_DEMO_PROFILE;

  const showSidebar = Boolean(profile) && !editingProfile;

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <AppHeader
        currentScreen={screen}
        onNavigate={handleNavigate}
        hasProfile={showSidebar}
        userName={effectiveProfile.name}
      />

      <div className={showSidebar ? 'lg:pl-[236px]' : undefined}>
      {(!profile || screen === 'onboarding' || editingProfile) && (
        <OnboardingView
          initialProfile={editingProfile && !addingFamilyMember ? profile : null}
          onSaveProfile={handleSaveProfile}
          onCancel={
            editingProfile
              ? () => {
                  setEditingProfile(false);
                  setAddingFamilyMember(false);
                }
              : undefined
          }
        />
      )}

      {profile && !editingProfile && screen === 'home' && (
        <HomeView
          profile={effectiveProfile}
          history={history}
          dailyTotals={dailyTotals}
          onClearTodayLog={handleClearTodayLog}
          onNavigate={handleNavigate}
          onOpenEvaluation={handleOpenEvaluation}
        />
      )}

      {profile && !editingProfile && screen === 'scanner' && (
        <ScannerView
          profile={effectiveProfile}
          language={speech.language}
          voiceTone={speech.voiceTone}
          onChangeLanguage={speech.setLanguage}
          onChangeVoiceTone={speech.setVoiceTone}
          muted={speech.muted}
          audioStatus={speech.audioStatus}
          audioError={speech.audioError}
          onToggleMute={speech.toggleMute}
          onUnlockAudio={speech.unlock}
          onTestAudio={() =>
            speech.replay(
              speech.language === 'ta'
                ? speech.voiceTone === 'funny'
                  ? `வணக்கம் ${effectiveProfile.name}! நான் ரெடி — ஸ்வீட் எடுத்தா உங்க சுகரைக் காட்டி கொடுத்துடுவேன்!`
                  : 'தமிழ் குரல் உதவி தயாராக உள்ளது. பழம் அல்லது உணவுப் பொருளைக் காட்டினால் உடனடியாக தகவல் சொல்லப்படும்.'
                : speech.voiceTone === 'funny'
                  ? `Hey ${effectiveProfile.name}! Funny voice mode is ready — show me a snack and I will spill the truth!`
                  : 'Audio feedback is ready. Hold a fruit or product to trigger spoken guidance, or tap Identify and speak.',
            )
          }
          onPlayChime={speech.playChime}
          onSpeakInstant={speech.speakInstant}
          onSpeakAlert={(text) => speech.speak(text, { fastLive: true })}
          onReplayAudio={(text) => speech.replay(text)}
          onOpenDebugLab={() => handleNavigate('debug')}
          onAddToCompare={(item) => {
            handleAddToBasket(item);
            handleNavigate('compare');
          }}
          onAutoRecordReady={handleAutoRecordSaved}
          onOpenEvaluation={handleOpenEvaluation}
          onEvaluationReady={handleEvaluationReady}
        />
      )}

      {profile && !editingProfile && screen === 'compare' && (
        <CompareView
          profile={effectiveProfile}
          basket={basket}
          language={speech.language}
          voiceTone={speech.voiceTone}
          isSpeaking={speech.isSpeaking}
          onChangeLanguage={speech.setLanguage}
          onChangeVoiceTone={speech.setVoiceTone}
          onAddItem={handleAddToBasket}
          onReplaceBasket={handleReplaceBasket}
          onRemoveItem={handleRemoveBasketItem}
          onClearBasket={handleClearBasket}
          onEvaluateItem={handleEvaluateLookupFromBasket}
          onSpeakRanking={(text) => speech.replay(text)}
        />
      )}

      {profile && !editingProfile && screen === 'genetic' && (
        <GeneticAwarenessView
          profile={effectiveProfile}
          onUpdateFamilyHistory={handleUpdateFamilyHistory}
          onOpenScanner={() => handleNavigate('scanner')}
        />
      )}

      {profile && !editingProfile && screen === 'debug' && (
        <DebugLabView
          muted={speech.muted}
          isSpeechSupported={speech.isSupported}
          isSpeaking={speech.isSpeaking}
          audioBlocked={speech.audioBlocked}
          audioStatus={speech.audioStatus}
          autoEvaluating={autoEvaluating}
          autoError={autoError}
          latestResult={latestAutoResult}
          onUnlockAudio={speech.unlock}
          onReplaySpeech={(text) => speech.replay(text)}
          onTestAudio={() =>
            speech.replay(
              speech.language === 'ta'
                ? 'தமிழ் குரல் உதவி செயல்படுகிறது. உணவுப் பொருளைக் காட்டவும்.'
                : 'Audio feedback is working. Hold a food item or tap Manual override to hear guidance.',
            )
          }
          onToggleMute={speech.toggleMute}
          onOpenEvaluation={handleOpenEvaluation}
          onAutoGraspTriggered={(payload) => void handleDebugAutoGrasp(payload)}
        />
      )}

      {profile && !editingProfile && screen === 'evaluation' && activeEvaluation && (
        <EvaluationView
          record={activeEvaluation}
          profile={effectiveProfile}
          isSpeechSupported={speech.isSupported}
          isSpeaking={speech.isSpeaking}
          audioBlocked={speech.audioBlocked}
          muted={speech.muted}
          onSpeak={(text) => speech.speak(text, { force: true })}
          onReplay={(text) => speech.replay(text)}
          onStopSpeech={speech.stop}
          onToggleMute={speech.toggleMute}
          onScanAnother={() => handleNavigate('scanner')}
          onBack={() => handleNavigate(previousScreen)}
          onLogMeal={handleLogMeal}
          onSelectSwap={handleEvaluateLookupFromBasket}
          onRecheckIngredients={(ingredientsText) => {
            const updated = evaluateFoodAgainstProfile({
              id: activeEvaluation.id,
              createdAt: activeEvaluation.createdAt,
              inputMode: activeEvaluation.inputMode,
              imagePreviewDataUrl: activeEvaluation.imagePreviewDataUrl,
              product: {
                ...activeEvaluation.product,
                ingredientsText,
              },
              nutrition: activeEvaluation.nutrition,
              provenance: activeEvaluation.provenance,
              profile: effectiveProfile,
              aiNote: activeEvaluation.aiNote,
              language: speech.language,
              voiceTone: speech.voiceTone,
              needsIngredientsPhoto: false,
              webSources: activeEvaluation.webSources,
            });
            setActiveEvaluation(updated);
            setHistory((prev) => {
              const next = [updated, ...prev.filter((item) => item.id !== updated.id)];
              saveHistory(next);
              return next;
            });
            speech.speak(updated.spokenMessage, { force: true });
          }}
        />
      )}

      {profile && !editingProfile && screen === 'history' && (
        <HistoryView
          history={history}
          onOpenEvaluation={handleOpenEvaluation}
          onDeleteItem={handleDeleteHistoryItem}
          onStartScan={() => handleNavigate('scanner')}
        />
      )}

      {profile && !editingProfile && screen === 'profile' && (
        <ProfileView
          profile={effectiveProfile}
          profiles={profiles}
          activeProfileId={activeProfileId}
          historyCount={history.length}
          language={speech.language}
          voiceTone={speech.voiceTone}
          activeVoiceName={speech.activeVoiceName}
          audioError={speech.audioError}
          onChangeLanguage={speech.setLanguage}
          onChangeVoiceTone={speech.setVoiceTone}
          onTestVoice={() => {
            const greetings: Record<AppLanguage, string> = {
              en:
                speech.voiceTone === 'funny'
                  ? `Hey ${effectiveProfile.name}! Funny voice mode is live. Pick a cupcake and watch me roast it gently!`
                  : 'Hello. English neural voice guidance is ready.',
              ta:
                speech.voiceTone === 'funny'
                  ? `${effectiveProfile.name}, உங்களுக்கு சுகர் ஆல்ரெடி அதிகமா இருக்கு. ஆனா கவலைப்படாதீங்க, நான் பார்த்துக்கிறேன்!`
                  : 'வணக்கம். தமிழ் குரல் உதவி தயாராக உள்ளது.',
              hi: 'नमस्ते। हिन्दी आवाज़ सहायता तैयार है। किसी भी खाने को स्कैन करें।',
              te: 'నమస్కారం. తెలుగు వాయిస్ సహాయం సిద్ధంగా ఉంది. ఏ ఆహారాన్నైనా స్కాన్ చేయండి.',
              ml: 'നമസ്കാരം. മലയാളം ശബ്ദ സഹായി തയ്യാറാണ്. ഏത് ഭക്ഷണവും സ്കാൻ ചെയ്യൂ.',
              kn: 'ನಮಸ್ಕಾರ. ಕನ್ನಡ ಧ್ವನಿ ಸಹಾಯ ಸಿದ್ಧವಾಗಿದೆ. ಯಾವುದೇ ಆಹಾರವನ್ನು ಸ್ಕ್ಯಾನ್ ಮಾಡಿ.',
            };
            speech.replay(greetings[speech.language]);
          }}
          onEditProfile={() => {
            setAddingFamilyMember(false);
            setEditingProfile(true);
          }}
          onSwitchProfile={handleSwitchProfile}
          onAddFamilyMember={() => {
            setAddingFamilyMember(true);
            setEditingProfile(true);
          }}
          onDeleteProfile={handleDeleteFamilyProfile}
          onOpenGenetic={() => handleNavigate('genetic')}
          onClearHistory={handleClearHistory}
          onClearAllData={handleClearAllData}
        />
      )}
      </div>
    </div>
  );
}
