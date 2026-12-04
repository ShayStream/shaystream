import {
  ArrowDownToLine,
  AudioLines,
  Check,
  ChevronDown,
  ChevronRight,
  Disc3,
  Headphones,
  Heart,
  LoaderCircle,
  LogIn,
  LogOut,
  Moon,
  MoreHorizontal,
  Music2,
  Pause,
  Play,
  Plus,
  Search,
  Settings2,
  SkipBack,
  SkipForward,
  Sun,
  Users,
  X,
} from "lucide-react";
import {
  type ChangeEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ACCOUNT_ROLES,
  TRACK_AUDIENCE_ROLES,
  supabase,
  type AccountRole,
  type AccountRoleRecord,
  type Track,
  type TrackAudienceRole,
  type TrackDraft,
  getMediaUrl,
} from "./lib/supabase";
import { getSunoEmbedUrl, normalizeSunoSongUrl } from "./lib/suno";
import { getSpotifyEmbedUrl, normalizeSpotifyTrackUrl } from "./lib/spotify";

type Theme = "system" | "light" | "dark";
type LibraryFilter = "all" | "songs" | "videos" | "roles";

const THEME_OPTIONS: { value: Theme; label: string }[] = [
  { value: "system", label: "Device" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const TRACKS_CACHE_KEY = "shaystreams-tracks-v1";
const PLAYER_CACHE_KEY = "shaystreams-player-v1";
const THEME_CACHE_KEY = "shaystreams-theme-v1";

const readTrackCache = (): Track[] => {
  try {
    const stored = localStorage.getItem(TRACKS_CACHE_KEY);
    if (!stored) return [];
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed)
      ? (parsed as Track[]).map((track) => ({
          ...track,
          spotify_url: track.spotify_url ?? null,
          audience_roles: Array.isArray(track.audience_roles)
            ? track.audience_roles
            : ["Family", "Others"],
        }))
      : [];
  } catch {
    return [];
  }
};

const readPlayerCache = () => {
  try {
    const stored = localStorage.getItem(PLAYER_CACHE_KEY);
    if (!stored) return { trackId: "", time: 0, volume: 0.8 };
    const parsed = JSON.parse(stored) as {
      trackId?: string;
      time?: number;
      volume?: number;
    };
    return {
      trackId: parsed.trackId ?? "",
      time: Number.isFinite(parsed.time) ? Math.max(0, parsed.time ?? 0) : 0,
      volume: Number.isFinite(parsed.volume)
        ? Math.min(1, Math.max(0, parsed.volume ?? 0.8))
        : 0.8,
    };
  } catch {
    return { trackId: "", time: 0, volume: 0.8 };
  }
};

const messageFrom = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Please try again.";

const accountRoleFrom = (value: string): AccountRole | null =>
  ACCOUNT_ROLES.find((role) => role === value) ?? null;

function App() {
  const cachedPlayer = useMemo(readPlayerCache, []);
  const [tracks, setTracks] = useState<Track[]>(readTrackCache);
  const [currentTrackId, setCurrentTrackId] = useState(cachedPlayer.trackId);
  const [currentTime, setCurrentTime] = useState(cachedPlayer.time);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(cachedPlayer.volume);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(Boolean(supabase));
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [session, setSession] = useState<Awaited<
    ReturnType<NonNullable<typeof supabase>["auth"]["getSession"]>
  >["data"]["session"]>(null);
  const [accountRole, setAccountRole] = useState<AccountRole>("Others");
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [search, setSearch] = useState("");
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem(THEME_CACHE_KEY);
    return saved === "light" || saved === "dark" ? saved : "system";
  });
  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false);
  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">("light");
  const [showLyrics, setShowLyrics] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [showPasswordRecovery, setShowPasswordRecovery] = useState(false);
  const [showProfileSetup, setShowProfileSetup] = useState(false);
  const [accountRoles, setAccountRoles] = useState<AccountRoleRecord[]>([]);
  const [isLoadingAccountRoles, setIsLoadingAccountRoles] = useState(false);
  const [updatingAccountEmail, setUpdatingAccountEmail] = useState("");
  const [editingTrack, setEditingTrack] = useState<Track | null | "new">(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isPlayingLocalOnly, setIsPlayingLocalOnly] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const audioRef = useRef<HTMLAudioElement>(null);
  const playOnSelect = useRef(false);
  const tracksLoadRequest = useRef(0);
  const themeSelectRef = useRef<HTMLDivElement>(null);
  const themeTriggerRef = useRef<HTMLButtonElement>(null);
  const themeOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const currentTrack = tracks.find((track) => track.id === currentTrackId) ?? null;
  const currentAudioUrl = currentTrack?.audio_path
    ? getMediaUrl(currentTrack.audio_path)
    : null;
  const currentSunoUrl = currentTrack?.suno_url ?? null;
  const currentSunoEmbedUrl = getSunoEmbedUrl(currentSunoUrl);
  const currentSpotifyUrl = currentTrack?.spotify_url ?? null;
  const currentSpotifyEmbedUrl = getSpotifyEmbedUrl(currentSpotifyUrl);
  const currentCoverUrl = getMediaUrl(currentTrack?.cover_path ?? null);
  const isManager = accountRole === "Admin";
  const playerIsPlaying = currentAudioUrl ? isPlaying : isPlayingLocalOnly;

  const loadTracks = useCallback(async (background = false) => {
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    const requestId = ++tracksLoadRequest.current;
    if (background) setIsRefreshing(true);
    else setIsLoading(true);
    setError("");

    const { data, error: loadError } = await supabase
      .from("tracks")
      .select(
        "id,title,artist,album,media_type,audio_path,suno_url,spotify_url,kinescope_id,audience_roles,lyrics,cover_path,created_at,updated_at",
      )
      .order("updated_at", { ascending: false });

    if (requestId !== tracksLoadRequest.current) return;

    if (loadError) {
      setError(`Couldn't load your library: ${loadError.message}`);
    } else if (data) {
      const freshTracks = data as Track[];
      setTracks(freshTracks);
      localStorage.setItem(TRACKS_CACHE_KEY, JSON.stringify(freshTracks));
    }

    setIsLoading(false);
    setIsRefreshing(false);
  }, []);

  useEffect(() => {
    if (!session) {
      setAccountRole("Others");
      setShowProfileSetup(false);
      return;
    }

    let active = true;
    setAccountRole("Others");
    const client = supabase;
    if (!client) return;

    client
      .from("profiles")
      .select("first_name,last_name")
      .eq("user_id", session.user.id)
      .maybeSingle()
      .then(({ data, error: profileError }) => {
        if (!active) return;
        if (profileError) {
          setError(`Couldn't load your profile: ${profileError.message}`);
          return;
        }
        setShowProfileSetup(!data);
      });

    client
      .from("user_roles")
      .select("role")
      .eq("user_id", session.user.id)
      .maybeSingle()
      .then(({ data, error: roleError }) => {
        if (!active) return;
        if (roleError) {
          setError(`Couldn't load your account role: ${roleError.message}`);
          return;
        }
        if (
          data?.role === "Admin" ||
          data?.role === "Family" ||
          data?.role === "Others"
        ) {
          setAccountRole(data.role);
        }
      });

    return () => {
      active = false;
    };
  }, [session]);

  useEffect(() => {
    if (filter === "roles" && !isManager) setFilter("all");
  }, [filter, isManager]);

  useEffect(() => {
    void loadTracks();
  }, [loadTracks, session]);

  useEffect(() => {
    if (!currentTrackId || accountRole !== "Others") return;
    const selectedTrack = tracks.find((track) => track.id === currentTrackId);
    if (selectedTrack && !selectedTrack.audience_roles.includes(accountRole)) {
      setCurrentTrackId("");
      setCurrentTime(0);
      setIsPlaying(false);
      setIsPlayingLocalOnly(false);
    }
  }, [accountRole, currentTrackId, tracks]);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) setError(`Couldn't check your sign-in: ${sessionError.message}`);
      setSession(data.session);
    });
    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === "PASSWORD_RECOVERY") {
        setShowProfileSetup(false);
        setShowPasswordRecovery(true);
      }
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!supabase || !isManager) return;
    const client = supabase;
    const channel = client
      .channel("family-music-tracks")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tracks" },
        () => void loadTracks(true),
      )
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [isManager, loadTracks]);

  useEffect(() => {
    localStorage.setItem(TRACKS_CACHE_KEY, JSON.stringify(tracks));
  }, [tracks]);

  useEffect(() => {
    localStorage.setItem(
      PLAYER_CACHE_KEY,
      JSON.stringify({
        trackId: currentTrackId,
        time: currentTime,
        volume,
      }),
    );
  }, [currentTrackId, currentTime, volume]);

  useEffect(() => {
    localStorage.setItem(THEME_CACHE_KEY, theme);
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const updateTheme = () =>
      setResolvedTheme(
        theme === "system" ? (mediaQuery.matches ? "dark" : "light") : theme,
      );
    updateTheme();
    mediaQuery.addEventListener("change", updateTheme);
    return () => mediaQuery.removeEventListener("change", updateTheme);
  }, [theme]);

  useEffect(() => {
    if (!isThemeMenuOpen) return;

    const selectedIndex = THEME_OPTIONS.findIndex((option) => option.value === theme);
    themeOptionRefs.current[selectedIndex]?.focus();
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !themeSelectRef.current?.contains(event.target)
      ) {
        setIsThemeMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer);
  }, [isThemeMenuOpen, theme]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, [volume]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentAudioUrl) {
      setIsPlaying(false);
      return;
    }
    audio.load();
    if (!playOnSelect.current) {
      setIsPlaying(false);
      return;
    }
    playOnSelect.current = false;
    const tryPlay = async () => {
      try {
        await audio.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    };
    void tryPlay();
  }, [currentAudioUrl]);

  const visibleTracks = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return tracks.filter((track) => {
        const isVisibleToRole =
          accountRole !== "Others" || track.audience_roles.includes(accountRole);
      const matchesFilter =
        filter === "all" ||
        (filter === "songs" &&
          Boolean(track.audio_path || track.suno_url || track.spotify_url)) ||
        (filter === "videos" && Boolean(track.kinescope_id));
      const matchesSearch =
        !query ||
        [track.title, track.artist, track.album].some((value) =>
          value.toLocaleLowerCase().includes(query),
        );
      return isVisibleToRole && matchesFilter && matchesSearch;
    });
  }, [accountRole, filter, search, tracks]);

  const selectTrack = (track: Track, shouldPlay = true) => {
    setError("");
    if (track.id === currentTrackId) {
      if (!shouldPlay) return;
      if (track.audio_path && audioRef.current) {
        void audioRef.current.play().then(
          () => setIsPlaying(true),
          (playError: unknown) => setError(`Couldn't play this song: ${messageFrom(playError)}`),
        );
      } else if (track.kinescope_id) {
        setIsPlayingLocalOnly(true);
      }
      return;
    }
    playOnSelect.current = shouldPlay && Boolean(track.audio_path);
    setCurrentTrackId(track.id);
    setCurrentTime(0);
    setIsPlaying(Boolean(track.audio_path && shouldPlay));
    setIsPlayingLocalOnly(Boolean(shouldPlay && !track.audio_path && track.kinescope_id));
  };

  const togglePlayback = async () => {
    const audio = audioRef.current;
    if (!audio) {
      if (currentTrack?.kinescope_id) setIsPlayingLocalOnly((playing) => !playing);
      else if (tracks.length) selectTrack(tracks[0]);
      return;
    }
    if (audio.paused) {
      try {
        await audio.play();
        setIsPlaying(true);
      } catch (playError) {
        setError(`Couldn't play this song: ${messageFrom(playError)}`);
      }
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  };

  const playRelative = (offset: number) => {
    if (!tracks.length) return;
    const currentIndex = tracks.findIndex((track) => track.id === currentTrackId);
    const nextIndex =
      currentIndex < 0
        ? 0
        : (currentIndex + offset + tracks.length) % tracks.length;
    selectTrack(tracks[nextIndex]);
  };

  const saveTrack = async (draft: TrackDraft) => {
    const client = supabase;
    if (!client || !session || !isManager) {
      setError("Sign in with an Admin account to manage the library.");
      return;
    }
    setIsSaving(true);
    setError("");
    setNotice("");

    try {
      const sunoUrl = draft.suno_url?.trim()
        ? normalizeSunoSongUrl(draft.suno_url)
        : null;
      const spotifyUrl = draft.spotify_url?.trim()
        ? normalizeSpotifyTrackUrl(draft.spotify_url)
        : null;
      if (draft.suno_url?.trim() && !sunoUrl) {
        throw new Error("Enter a valid public Suno song link.");
      }
      if (draft.spotify_url?.trim() && !spotifyUrl) {
        throw new Error("Enter a valid public Spotify track link.");
      }
      if (sunoUrl && spotifyUrl) {
        throw new Error("Use one streaming link per song.");
      }

      const uploadFile = async (file: File, folder: string) => {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "-");
        const path = `${folder}/${crypto.randomUUID()}-${safeName}`;
        const { error: uploadError } = await client.storage
          .from("family-media")
          .upload(path, file, { upsert: false, contentType: file.type || undefined });
        if (uploadError) throw uploadError;
        return path;
      };

      const audioPath =
        draft.media_type === "video" || sunoUrl || spotifyUrl
          ? null
          : draft.audioFile
            ? await uploadFile(draft.audioFile, "audio")
            : draft.audio_path;
      const coverPath = draft.coverFile
        ? await uploadFile(draft.coverFile, "covers")
        : draft.cover_path;
      const now = new Date().toISOString();
      const record = {
        id: draft.id ?? crypto.randomUUID(),
        title: draft.title.trim(),
        artist: draft.artist.trim(),
        album: draft.album.trim(),
        media_type: draft.media_type,
        audio_path: audioPath,
        suno_url: draft.media_type === "video" ? null : sunoUrl,
        spotify_url: draft.media_type === "video" ? null : spotifyUrl,
        kinescope_id:
          draft.media_type === "audio" ? null : draft.kinescope_id?.trim() || null,
        audience_roles: draft.audience_roles,
        lyrics: draft.lyrics?.trim() || null,
        cover_path: coverPath,
        updated_at: now,
        ...(!draft.id ? { created_at: now } : {}),
      };
      const { error: saveError } = await client.from("tracks").upsert(record);
      if (saveError) throw saveError;

      setEditingTrack(null);
      setNotice(draft.id ? "Your changes are saved." : "Added to your family library.");
      await loadTracks(true);
    } catch (saveError) {
      setError(`Couldn't save this item: ${messageFrom(saveError)}`);
    } finally {
      setIsSaving(false);
    }
  };

  const deleteTrack = async (track: Track) => {
    if (!supabase || !session || !isManager) return;
    if (!window.confirm(`Remove “${track.title}” from your library?`)) return;
    setError("");
    try {
      const { error: deleteError } = await supabase
        .from("tracks")
        .delete()
        .eq("id", track.id);
      if (deleteError) throw deleteError;
      setTracks((existing) => existing.filter((item) => item.id !== track.id));
      const paths = [track.audio_path, track.cover_path].filter(
        (path): path is string => Boolean(path),
      );
      if (paths.length) {
        const { error: storageError } = await supabase.storage
          .from("family-media")
          .remove(paths);
        if (storageError) throw storageError;
      }
      if (currentTrackId === track.id) {
        audioRef.current?.pause();
        setCurrentTrackId("");
        setCurrentTime(0);
      }
      setNotice("Removed from your family library.");
      await loadTracks(true);
    } catch (deleteError) {
      setError(`Couldn't remove this item: ${messageFrom(deleteError)}`);
    }
  };

  const signIn = async (email: string, password: string) => {
    if (!supabase) throw new Error("Connect Supabase before signing in.");
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (signInError) throw signInError;
    setShowAuth(false);
    setNotice("You're signed in.");
  };

  const sendPasswordReset = async (email: string) => {
    if (!supabase) throw new Error("Connect Supabase before requesting a password reset.");
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin,
    });
    if (resetError) throw resetError;
    setShowAuth(false);
    setNotice("If an account exists for that email, you'll receive a password reset link.");
  };

  const updateRecoveredPassword = async (password: string) => {
    if (!supabase) throw new Error("Connect Supabase before updating your password.");
    const { error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError) throw updateError;
    setShowPasswordRecovery(false);
    setNotice("Your password has been updated.");
  };

  const signUp = async (
    email: string,
    password: string,
    firstName: string,
    lastName: string,
  ) => {
    if (!supabase) throw new Error("Connect Supabase before creating an account.");
    if (!firstName.trim() || !lastName.trim()) {
      throw new Error("Enter both your first and last name.");
    }
    const { data, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          first_name: firstName.trim(),
          last_name: lastName.trim(),
        },
      },
    });
    if (signUpError) throw signUpError;
    setShowAuth(false);
    setNotice(
      data.session
        ? "Your account is ready. You're signed in as Others."
        : "Check your email to confirm your new account. It will have the Others role.",
    );
  };

  const saveProfile = async (firstName: string, lastName: string) => {
    if (!supabase || !session) throw new Error("Sign in before saving your profile.");
    if (!firstName.trim() || !lastName.trim()) {
      throw new Error("Enter both your first and last name.");
    }
    const { error: saveError } = await supabase.from("profiles").upsert({
      user_id: session.user.id,
      first_name: firstName.trim(),
      last_name: lastName.trim(),
    });
    if (saveError) throw saveError;
    setShowProfileSetup(false);
    setNotice("Your profile is complete.");
  };

  const signOut = async () => {
    if (!supabase) return;
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) setError(`Couldn't sign out: ${signOutError.message}`);
  };

  const loadAccountRoles = async () => {
    if (!supabase || !isManager) return;
    setIsLoadingAccountRoles(true);
    setError("");
    const { data, error: loadError } = await supabase.rpc("admin_list_account_roles");
    if (loadError) {
      setError(`Couldn't load account roles: ${loadError.message}`);
    } else {
      setAccountRoles((data ?? []) as AccountRoleRecord[]);
    }
    setIsLoadingAccountRoles(false);
  };

  const setUserRole = async (email: string, role: AccountRole) => {
    if (!supabase || !isManager) return;
    setUpdatingAccountEmail(email);
    setError("");
    const { error: updateError } = await supabase.rpc("admin_set_account_role", {
      target_email: email,
      target_role: role,
    });
    if (updateError) {
      setError(`Couldn't update ${email}'s role: ${updateError.message}`);
    } else {
      setAccountRoles((accounts) =>
        accounts.map((account) => (account.email === email ? { ...account, role } : account)),
      );
      if (email.toLowerCase() === session?.user.email?.toLowerCase()) {
        setAccountRole(role);
        if (role !== "Admin") setFilter("all");
      }
      setNotice(`${email} is now ${role}.`);
    }
    setUpdatingAccountEmail("");
  };

  const progress = duration ? Math.min(100, (currentTime / duration) * 100) : 0;
  const themeIcon = theme === "dark" ? <Moon size={16} /> : <Sun size={16} />;

  return (
    <main className="app-shell" data-theme={resolvedTheme}>
      <header className="topbar">
        <a className="brand" href="#" aria-label="ShayStreams home">
          <span className="brand-mark"><AudioLines size={21} strokeWidth={2.2} /></span>
          <span className="brand-copy">
            <strong>ShayStreams</strong>
            <span>music for home</span>
          </span>
        </a>
        <div className="topbar-actions">
          <label className="search-box">
            <Search size={17} />
            <input
              aria-label="Search music"
              placeholder="Find a song, artist..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            {search && (
              <button
                className="icon-button search-clear"
                aria-label="Clear search"
                onClick={() => setSearch("")}
              >
                <X size={15} />
              </button>
            )}
          </label>
          <div className="theme-select" ref={themeSelectRef}>
            <button
              ref={themeTriggerRef}
              className="theme-select-trigger"
              type="button"
              aria-label={`Color theme: ${THEME_OPTIONS.find((option) => option.value === theme)?.label}`}
              aria-haspopup="menu"
              aria-expanded={isThemeMenuOpen}
              aria-controls="theme-menu"
              onClick={() => setIsThemeMenuOpen((open) => !open)}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  setIsThemeMenuOpen(true);
                }
              }}
            >
              <span className="theme-icon" aria-hidden="true">{themeIcon}</span>
              <span>{THEME_OPTIONS.find((option) => option.value === theme)?.label}</span>
              <ChevronDown size={14} className="theme-chevron" aria-hidden="true" />
            </button>
            {isThemeMenuOpen && (
              <div
                id="theme-menu"
                className="theme-menu"
                role="menu"
                aria-label="Color theme options"
                onKeyDown={(event) => {
                  const options = themeOptionRefs.current.filter(
                    (option): option is HTMLButtonElement => option !== null,
                  );
                  const focusedIndex = options.findIndex(
                    (option) => option === document.activeElement,
                  );
                  let nextIndex: number | null = null;
                  if (event.key === "ArrowDown") {
                    nextIndex = (focusedIndex + 1) % options.length;
                  } else if (event.key === "ArrowUp") {
                    nextIndex = (focusedIndex - 1 + options.length) % options.length;
                  } else if (event.key === "Home") {
                    nextIndex = 0;
                  } else if (event.key === "End") {
                    nextIndex = options.length - 1;
                  } else if (event.key === "Escape") {
                    setIsThemeMenuOpen(false);
                    themeTriggerRef.current?.focus();
                  } else if (event.key === "Tab") {
                    setIsThemeMenuOpen(false);
                  }
                  if (nextIndex !== null) {
                    event.preventDefault();
                    options[nextIndex]?.focus();
                  }
                }}
              >
                {THEME_OPTIONS.map((option, index) => (
                  <button
                    key={option.value}
                    ref={(element) => {
                      themeOptionRefs.current[index] = element;
                    }}
                    className="theme-menu-item"
                    type="button"
                    role="menuitemradio"
                    aria-checked={theme === option.value}
                    tabIndex={theme === option.value ? 0 : -1}
                    onClick={() => {
                      setTheme(option.value);
                      setIsThemeMenuOpen(false);
                      themeTriggerRef.current?.focus();
                    }}
                  >
                    <span>{option.label}</span>
                    {theme === option.value && <Check size={15} aria-hidden="true" />}
                  </button>
                ))}
              </div>
            )}
          </div>
          {session?.user ? (
            <button className="account-button signed-in" onClick={() => void signOut()}>
              <span className="avatar">{session?.user.email?.slice(0, 1).toUpperCase()}</span>
              <span className="account-label">{accountRole}</span>
              <span className="account-label">Sign out</span>
              <LogOut size={15} />
            </button>
          ) : (
            <button
              className="account-button"
              onClick={() => (supabase ? setShowAuth(true) : setNotice("Connect Supabase to sign in and manage your library."))}
            >
              <LogIn size={16} />
              <span>Sign in</span>
            </button>
          )}
        </div>
      </header>

      <div className="main-layout">
        <aside className="sidebar">
          <div className="sidebar-label">YOUR SPACE</div>
          <nav className="library-nav" aria-label="Library filters">
            <button
              className={filter === "all" ? "nav-item active" : "nav-item"}
              onClick={() => setFilter("all")}
            >
              <Disc3 size={18} />
              <span>Everything</span>
              <span className="nav-count">{visibleTracks.length}</span>
            </button>
            <button
              className={filter === "songs" ? "nav-item active" : "nav-item"}
              onClick={() => setFilter("songs")}
            >
              <Music2 size={18} />
              <span>Songs</span>
            </button>
            <button
              className={filter === "videos" ? "nav-item active" : "nav-item"}
              onClick={() => setFilter("videos")}
            >
              <Play size={18} />
              <span>Videos</span>
            </button>
            {isManager && (
              <button
                className={filter === "roles" ? "nav-item active" : "nav-item"}
                onClick={() => {
                  setFilter("roles");
                  void loadAccountRoles();
                }}
              >
                <Users size={18} />
                <span>Roles</span>
              </button>
            )}
          </nav>

          <div className="sidebar-note">
            <span className="note-icon"><Heart size={16} fill="currentColor" /></span>
            <p>A little corner for the songs that feel like home.</p>
          </div>

          <div className="sidebar-bottom">
            {isManager ? (
              <button className="side-manage" onClick={() => setEditingTrack("new")}>
                <Plus size={17} />
                <span>Add to library</span>
              </button>
            ) : session ? (
              <div className="sidebar-role">
                <Users size={15} />
                <span>{accountRole} account</span>
              </div>
            ) : (
              <button
                className="side-manage side-manage-quiet"
                onClick={() => setShowAuth(true)}
                disabled={!supabase}
              >
                <Settings2 size={16} />
                <span>Manage library</span>
              </button>
            )}
            <div className="sidebar-footer">
              <span className="status-dot" />
              <span>{supabase ? "Your family library" : "Waiting for Supabase setup"}</span>
            </div>
          </div>
        </aside>

        <section className="content-area">
          {filter === "roles" && isManager ? (
            <AccountRolesPage
              accounts={accountRoles}
              isLoading={isLoadingAccountRoles}
              updatingEmail={updatingAccountEmail}
              errorMessage={error}
              noticeMessage={notice}
              onClearMessage={() => { setError(""); setNotice(""); }}
              onReload={() => void loadAccountRoles()}
              onSetRole={(email, role) => void setUserRole(email, role)}
            />
          ) : (
          <>
          <div className="greeting-row">
            <div>
              <div className="eyebrow"><span className="eyebrow-line" /> A PLACE FOR YOUR FAVORITES</div>
              <h1>Good music, <em>good company.</em></h1>
              <p className="greeting-subtitle">
                Songs and videos your family can come back to, any time.
              </p>
            </div>
            <div className="greeting-art" aria-hidden="true">
              <span className="art-orbit orbit-one" />
              <span className="art-orbit orbit-two" />
              <span className="art-sun" />
              <span className="art-wave wave-one" />
              <span className="art-wave wave-two" />
              <span className="art-wave wave-three" />
              <Music2 className="art-note" size={25} />
            </div>
          </div>

          <div className="section-heading">
            <div className="section-title">
              <h2>{filter === "all" ? "Your collection" : filter === "songs" ? "Songs" : "Videos"}</h2>
              <span className="collection-count">{visibleTracks.length} {visibleTracks.length === 1 ? "item" : "items"}</span>
            </div>
            <div className="section-actions">
              {(isLoading || isRefreshing) && (
                <span className="refresh-indicator" aria-live="polite">
                  <LoaderCircle size={15} className="spin" />
                  {isLoading ? "Loading library" : "Syncing"}
                </span>
              )}
              {isManager && (
                <button className="add-button" onClick={() => setEditingTrack("new")}>
                  <Plus size={16} />
                  Add music
                </button>
              )}
            </div>
          </div>

          {(error || notice) && (
            <div className={error ? "message-banner error-banner" : "message-banner success-banner"} role={error ? "alert" : "status"}>
              <span>{error || notice}</span>
              <button
                className="icon-button"
                aria-label="Dismiss message"
                onClick={() => { setError(""); setNotice(""); }}
              >
                <X size={16} />
              </button>
            </div>
          )}

          {!supabase ? (
            <div className="setup-card">
              <div className="setup-icon"><Headphones size={24} /></div>
              <div className="setup-copy">
                <span className="setup-kicker">ONE QUICK SETUP</span>
                <h3>Your music room is ready.</h3>
                <p>Add your Supabase project keys and run the included setup script to start building your family collection.</p>
                <a className="text-link" href="README.md" target="_blank" rel="noreferrer">
                  See the setup guide <ChevronRight size={15} />
                </a>
              </div>
            </div>
          ) : isLoading && tracks.length === 0 ? (
            <div className="loading-card" aria-live="polite">
              <LoaderCircle size={25} className="spin" />
              <span>Bringing your library in...</span>
            </div>
          ) : visibleTracks.length === 0 ? (
            <div className="empty-card">
              <div className="empty-icon">{search ? <Search size={22} /> : <Music2 size={24} />}</div>
              <h3>{search ? "Nothing found just yet." : "Your collection starts here."}</h3>
              <p>
                {search
                  ? "Try another title or artist."
                  : isManager
                    ? "Add an MP3, Suno or Spotify song, a Kinescope video, or both. Your family will find it here."
                    : "When music is added to the family library, it will show up here."}
              </p>
              {isManager && !search && (
                <button className="add-button" onClick={() => setEditingTrack("new")}>
                  <Plus size={16} /> Add the first item
                </button>
              )}
            </div>
          ) : (
            <div className="track-grid">
              {visibleTracks.map((track, index) => {
                const cover = getMediaUrl(track.cover_path);
                const selected = currentTrackId === track.id;
                return (
                  <article className={selected ? "track-card selected" : "track-card"} key={track.id}>
                    <button className="cover-button" onClick={() => selectTrack(track)} aria-label={`Play ${track.title}`}>
                      <div className={`track-cover cover-tone-${index % 5}`}>
                        {cover ? (
                          <img src={cover} alt="" loading="lazy" />
                        ) : (
                          <Music2 size={29} strokeWidth={1.35} />
                        )}
                        {track.kinescope_id && <span className="video-tag"><Play size={11} fill="currentColor" /> VIDEO</span>}
                        {track.suno_url && <span className="suno-tag">SUNO</span>}
                        {track.spotify_url && <span className="spotify-tag">SPOTIFY</span>}
                        <span className="cover-play"><Play size={18} fill="currentColor" /></span>
                      </div>
                    </button>
                    <div className="track-info">
                      <div className="track-title-line">
                        <button className="track-title" onClick={() => selectTrack(track)}>{track.title}</button>
                        {selected && isPlaying && <AudioLines className="playing-mark" size={15} />}
                      </div>
                      <div className="track-meta">
                        <span>{track.artist || "Family collection"}</span>
                        {track.album && <><span className="meta-dot">·</span><span>{track.album}</span></>}
                      </div>
                    </div>
                    <div className="track-actions">
                      {track.lyrics && (
                        <button
                          className="icon-button lyrics-action"
                          aria-label={`Read lyrics for ${track.title}`}
                          title="Show lyrics"
                          onClick={() => { selectTrack(track, false); setShowLyrics(true); }}
                        >
                          <span>LYRICS</span>
                        </button>
                      )}
                      {isManager && (
                        <div className="card-manage-actions">
                          <button
                            className="icon-button"
                            aria-label={`Edit ${track.title}`}
                            title="Edit"
                            onClick={() => setEditingTrack(track)}
                          >
                            <MoreHorizontal size={19} />
                          </button>
                          <button
                            className="icon-button delete-action"
                            aria-label={`Remove ${track.title}`}
                            title="Remove"
                            onClick={() => void deleteTrack(track)}
                          >
                            <X size={17} />
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {currentSunoEmbedUrl && currentSunoUrl && (
            <section className="video-section suno-section">
              <div className="video-heading">
                <div>
                  <span className="eyebrow"><span className="eyebrow-line" /> SUNO PLAYER</span>
                  <h2>{currentTrack?.title}</h2>
                  <p>{currentTrack?.artist}</p>
                </div>
                <a
                  className="suno-open-link"
                  href={currentSunoUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open in Suno
                </a>
              </div>
              <div className="video-frame suno-frame">
                <iframe
                  src={currentSunoEmbedUrl}
                  title={`${currentTrack?.title ?? "Song"} on Suno`}
                  allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
                  allowFullScreen
                  loading="lazy"
                />
              </div>
            </section>
          )}

          {currentSpotifyEmbedUrl && currentSpotifyUrl && (
            <section className="video-section spotify-section">
              <div className="video-heading">
                <div>
                  <span className="eyebrow"><span className="eyebrow-line" /> SPOTIFY PLAYER</span>
                  <h2>{currentTrack?.title}</h2>
                  <p>{currentTrack?.artist}</p>
                </div>
                <a
                  className="suno-open-link"
                  href={currentSpotifyUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open in Spotify
                </a>
              </div>
              <div className="video-frame spotify-frame">
                <iframe
                  src={currentSpotifyEmbedUrl}
                  title={`${currentTrack?.title ?? "Song"} on Spotify`}
                  allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                  loading="lazy"
                />
              </div>
            </section>
          )}

          {currentTrack?.kinescope_id && (
            <section className="video-section">
              <div className="video-heading">
                <div>
                  <span className="eyebrow"><span className="eyebrow-line" /> NOW ON SCREEN</span>
                  <h2>{currentTrack.title}</h2>
                  <p>{currentTrack.artist}</p>
                </div>
                <button className="icon-button close-video" aria-label="Close video" onClick={() => { setCurrentTrackId(""); setIsPlayingLocalOnly(false); }}>
                  <X size={18} />
                </button>
              </div>
              <div className="video-frame">
                <iframe
                  src={`https://kinescope.io/embed/${encodeURIComponent(currentTrack.kinescope_id)}?autoplay=${isPlayingLocalOnly ? "1" : "0"}`}
                  title={`${currentTrack.title} on Kinescope`}
                  allow="autoplay; fullscreen; picture-in-picture; encrypted-media;"
                  allowFullScreen
                  loading="lazy"
                />
              </div>
            </section>
          )}

          <footer className="content-footer">
            <span>Made for listening together.</span>
            <span className="footer-heart">with care <Heart size={12} fill="currentColor" /></span>
          </footer>
          </>
          )}
        </section>
      </div>

      <footer className="player-bar" aria-label="Music player">
        <div className="now-playing">
          <div className="mini-cover">
            {currentCoverUrl ? <img src={currentCoverUrl} alt="" /> : <Music2 size={19} />}
          </div>
          <div className="now-playing-copy">
            <strong>{currentTrack?.title ?? "Pick something to play"}</strong>
            <span>{currentTrack?.artist || (currentTrack ? "Family collection" : "The good stuff is in your library")}</span>
          </div>
          {currentTrack?.lyrics && (
            <button
              className={showLyrics ? "icon-button heart-action active" : "icon-button heart-action"}
              aria-label="Toggle lyrics"
              title="Lyrics"
              onClick={() => setShowLyrics((visible) => !visible)}
            >
              <Heart size={17} />
            </button>
          )}
        </div>
        <div className="player-controls">
          <div className="control-buttons">
            <button className="player-icon" aria-label="Previous track" onClick={() => playRelative(-1)} disabled={!tracks.length}>
              <SkipBack size={17} fill="currentColor" />
            </button>
            <button
              className="play-button"
              aria-label={isPlaying ? "Pause" : "Play"}
              onClick={() => void togglePlayback()}
              disabled={Boolean(currentSunoEmbedUrl || currentSpotifyEmbedUrl) || (!currentTrack && !tracks.length)}
              title={
                currentSunoEmbedUrl
                  ? "Use the Suno player above"
                  : currentSpotifyEmbedUrl
                    ? "Use the Spotify player above"
                    : undefined
              }
            >
              {playerIsPlaying ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
            </button>
            <button className="player-icon" aria-label="Next track" onClick={() => playRelative(1)} disabled={!tracks.length}>
              <SkipForward size={17} fill="currentColor" />
            </button>
          </div>
          <div className="timeline">
            <span>{formatTime(currentTime)}</span>
            <input
              type="range"
              min="0"
              max={duration || 0}
              step="1"
              value={Math.min(currentTime, duration || currentTime)}
              style={{ "--progress": `${progress}%` } as React.CSSProperties}
              aria-label="Song progress"
              onChange={(event) => {
                const nextTime = Number(event.target.value);
                setCurrentTime(nextTime);
                if (audioRef.current) audioRef.current.currentTime = nextTime;
              }}
              disabled={!currentAudioUrl || !duration}
            />
            <span>{formatTime(duration)}</span>
          </div>
        </div>
        <div className="player-extra">
          {currentAudioUrl && (
            <audio
              ref={audioRef}
              src={currentAudioUrl}
              preload="metadata"
              onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
              onLoadedMetadata={(event) => {
                const audio = event.currentTarget;
                setDuration(Number.isFinite(audio.duration) ? audio.duration : 0);
                if (currentTime > 0) audio.currentTime = currentTime;
              }}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              onEnded={() => playRelative(1)}
              onError={() => setError("This audio file couldn't be played. Check that the MP3 is available in Supabase Storage.")}
            />
          )}
          <span className="volume-icon"><AudioLines size={16} /></span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={volume}
            style={{ "--value": volume } as React.CSSProperties}
            aria-label="Volume"
            onChange={(event) => setVolume(Number(event.target.value))}
          />
          <button
            className={showLyrics ? "icon-button lyrics-toggle active" : "icon-button lyrics-toggle"}
            aria-label="Open lyrics"
            onClick={() => setShowLyrics((visible) => !visible)}
            disabled={!currentTrack?.lyrics}
            title="Lyrics"
          >
            <span>LYRICS</span>
          </button>
        </div>
      </footer>

      {showLyrics && currentTrack && (
        <div className="lyrics-overlay" role="dialog" aria-modal="true" aria-label={`Lyrics for ${currentTrack.title}`}>
          <button className="lyrics-backdrop" aria-label="Close lyrics" onClick={() => setShowLyrics(false)} />
          <section className="lyrics-panel">
            <div className="lyrics-panel-head">
              <div>
                <span className="eyebrow"><span className="eyebrow-line" /> WORDS TO SING ALONG</span>
                <h2>{currentTrack.title}</h2>
                <p>{currentTrack.artist}</p>
              </div>
              <button className="icon-button" aria-label="Close lyrics" onClick={() => setShowLyrics(false)}>
                <X size={19} />
              </button>
            </div>
            <div className="lyrics-body">
              {currentTrack.lyrics?.trim() || "Lyrics haven't been added for this song yet."}
            </div>
            <div className="lyrics-panel-foot">
              <span>Take your time. Sing it your way.</span>
              <Music2 size={17} />
            </div>
          </section>
        </div>
      )}

      {showAuth && (
        <AuthDialog
          onClose={() => setShowAuth(false)}
          onSignIn={signIn}
          onSignUp={signUp}
          onForgotPassword={sendPasswordReset}
          error={error}
          onClearError={() => setError("")}
        />
      )}
      {editingTrack && (
        <TrackDialog
          track={editingTrack === "new" ? null : editingTrack}
          isSaving={isSaving}
          onClose={() => !isSaving && setEditingTrack(null)}
          onSave={saveTrack}
        />
      )}
      {showProfileSetup && !showPasswordRecovery && session && (
        <ProfileSetupDialog onSave={saveProfile} />
      )}
      {showPasswordRecovery && (
        <PasswordRecoveryDialog onSave={updateRecoveredPassword} />
      )}
    </main>
  );
}

function AccountRolesPage({
  accounts,
  isLoading,
  updatingEmail,
  errorMessage,
  noticeMessage,
  onClearMessage,
  onReload,
  onSetRole,
}: {
  accounts: AccountRoleRecord[];
  isLoading: boolean;
  updatingEmail: string;
  errorMessage: string;
  noticeMessage: string;
  onClearMessage: () => void;
  onReload: () => void;
  onSetRole: (email: string, role: AccountRole) => void;
}) {
  return (
    <div className="roles-page">
      <div className="roles-page-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> ADMIN SETTINGS</div>
          <h1>Account roles</h1>
          <p>New accounts start as Others. Promote accounts to Family or Admin as needed.</p>
        </div>
        <button
          className="secondary-button roles-refresh"
          type="button"
          onClick={onReload}
          disabled={isLoading || Boolean(updatingEmail)}
        >
          {isLoading ? <LoaderCircle size={15} className="spin" /> : <Users size={15} />}
          Refresh accounts
        </button>
      </div>
      {(errorMessage || noticeMessage) && (
        <div
          className={errorMessage ? "message-banner error-banner" : "message-banner success-banner"}
          role={errorMessage ? "alert" : "status"}
        >
          <span>{errorMessage || noticeMessage}</span>
          <button
            className="icon-button"
            aria-label="Dismiss message"
            onClick={onClearMessage}
          >
            <X size={16} />
          </button>
        </div>
      )}
      <div className="account-role-list">
        {isLoading ? (
          <div className="loading-card" aria-live="polite">
            <LoaderCircle size={20} className="spin" />
            <span>Loading accounts</span>
          </div>
        ) : accounts.length ? (
          accounts.map((account) => (
            <label className="account-role-row" key={account.email}>
              <span className="account-role-identity">
                <strong>
                  {account.first_name && account.last_name
                    ? `${account.first_name} ${account.last_name}`
                    : "Name not provided"}
                </strong>
                <span>{account.email}</span>
              </span>
              <select
                aria-label={`Role for ${account.email}`}
                value={account.role}
                disabled={Boolean(updatingEmail)}
                onChange={(event) => {
                  const role = accountRoleFrom(event.target.value);
                  if (role) onSetRole(account.email, role);
                }}
              >
                {ACCOUNT_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
            </label>
          ))
        ) : (
          <p className="account-role-empty">No accounts found yet.</p>
        )}
      </div>
    </div>
  );
}

function AuthDialog({
  onClose,
  onSignIn,
  onSignUp,
  onForgotPassword,
  error,
  onClearError,
}: {
  onClose: () => void;
  onSignIn: (email: string, password: string) => Promise<void>;
  onSignUp: (
    email: string,
    password: string,
    firstName: string,
    lastName: string,
  ) => Promise<void>;
  onForgotPassword: (email: string) => Promise<void>;
  error: string;
  onClearError: () => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState("");
  const emailInputRef = useRef<HTMLInputElement>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setLocalError("");
    onClearError();
    try {
      if (mode === "sign-in") {
        await onSignIn(email.trim(), password);
      } else {
        await onSignUp(email.trim(), password, firstName.trim(), lastName.trim());
      }
    } catch (signInError) {
      setLocalError(
        `${mode === "sign-in" ? "Couldn't sign in" : "Couldn't create your account"}: ${messageFrom(signInError)}`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const requestPasswordReset = async () => {
    if (!emailInputRef.current?.reportValidity()) return;
    setSubmitting(true);
    setLocalError("");
    onClearError();
    try {
      await onForgotPassword(email.trim());
    } catch (resetError) {
      setLocalError(`Couldn't send a reset email: ${messageFrom(resetError)}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !submitting) onClose();
    }}>
      <section className="dialog-card auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title">
        <button className="icon-button dialog-close" aria-label="Close sign in" onClick={onClose}>
          <X size={18} />
        </button>
        <div className="dialog-icon"><LogIn size={20} /></div>
        <span className="dialog-kicker">FAMILY LIBRARY</span>
        <h2 id="auth-title">{mode === "sign-in" ? "Welcome back." : "Join the family."}</h2>
        <p className="dialog-subtitle">
          {mode === "sign-in"
            ? "Sign in to access the music shared with your account."
            : "Create an account to see music shared with Others. An Admin can promote you later."}
        </p>
        {(localError || error) && <div className="form-error" role="alert">{localError || error}</div>}
        <form onSubmit={(event) => void submit(event)} className="dialog-form">
          {mode === "sign-up" && (
            <div className="form-row auth-name-row">
              <label>
                First name
                <input
                  type="text"
                  autoComplete="given-name"
                  required
                  value={firstName}
                  onChange={(event) => setFirstName(event.target.value)}
                  placeholder="First name"
                />
              </label>
              <label>
                Last name
                <input
                  type="text"
                  autoComplete="family-name"
                  required
                  value={lastName}
                  onChange={(event) => setLastName(event.target.value)}
                  placeholder="Last name"
                />
              </label>
            </div>
          )}
          <label>
            Email
            <input
              ref={emailInputRef}
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              required
              autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
              minLength={mode === "sign-up" ? 8 : undefined}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Your password"
            />
          </label>
          {mode === "sign-in" && (
            <div className="forgot-password-row">
              <button
                className="text-button"
                type="button"
                onClick={() => void requestPasswordReset()}
                disabled={submitting}
              >
                {submitting ? "Sending reset link..." : "Forgot password?"}
              </button>
            </div>
          )}
          <button className="primary-button submit-button" type="submit" disabled={submitting}>
            {submitting ? <LoaderCircle size={16} className="spin" /> : <LogIn size={16} />}
            {submitting
              ? mode === "sign-in" ? "Signing in..." : "Creating account..."
              : mode === "sign-in" ? "Sign in" : "Create account"}
          </button>
        </form>
        <p className="auth-footnote">
          {mode === "sign-in" ? "New here? " : "Already have an account? "}
          <button
            className="text-button"
            type="button"
            onClick={() => {
              setMode((current) => current === "sign-in" ? "sign-up" : "sign-in");
              setLocalError("");
              onClearError();
            }}
          >
            {mode === "sign-in" ? "Create an account" : "Sign in"}
          </button>
        </p>
      </section>
    </div>
  );
}

function PasswordRecoveryDialog({
  onSave,
}: {
  onSave: (password: string) => Promise<void>;
}) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (password !== confirmPassword) {
      setError("The passwords don't match.");
      return;
    }

    setIsSaving(true);
    try {
      await onSave(password);
    } catch (saveError) {
      setError(`Couldn't update your password: ${messageFrom(saveError)}`);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="dialog-card auth-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="password-recovery-title"
      >
        <div className="dialog-icon"><LogIn size={20} /></div>
        <span className="dialog-kicker">ACCOUNT SECURITY</span>
        <h2 id="password-recovery-title">Choose a new password.</h2>
        <p className="dialog-subtitle">
          Set a new password to finish recovering your account.
        </p>
        {error && <div className="form-error" role="alert">{error}</div>}
        <form onSubmit={(event) => void submit(event)} className="dialog-form">
          <label>
            New password
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="At least 8 characters"
            />
          </label>
          <label>
            Confirm new password
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Enter your new password again"
            />
          </label>
          <button className="primary-button submit-button" type="submit" disabled={isSaving}>
            {isSaving ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />}
            {isSaving ? "Updating password..." : "Update password"}
          </button>
        </form>
      </section>
    </div>
  );
}

function ProfileSetupDialog({
  onSave,
}: {
  onSave: (firstName: string, lastName: string) => Promise<void>;
}) {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setIsSaving(true);
    try {
      await onSave(firstName.trim(), lastName.trim());
    } catch (saveError) {
      setError(`Couldn't save your name: ${messageFrom(saveError)}`);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="dialog-card auth-dialog profile-setup-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-setup-title"
      >
        <div className="dialog-icon"><Users size={20} /></div>
        <span className="dialog-kicker">ACCOUNT DETAILS</span>
        <h2 id="profile-setup-title">Add your name.</h2>
        <p className="dialog-subtitle">
          First and last name are required to use your account.
        </p>
        {error && <div className="form-error" role="alert">{error}</div>}
        <form onSubmit={(event) => void submit(event)} className="dialog-form">
          <div className="form-row auth-name-row">
            <label>
              First name
              <input
                type="text"
                autoComplete="given-name"
                required
                value={firstName}
                onChange={(event) => setFirstName(event.target.value)}
                placeholder="First name"
              />
            </label>
            <label>
              Last name
              <input
                type="text"
                autoComplete="family-name"
                required
                value={lastName}
                onChange={(event) => setLastName(event.target.value)}
                placeholder="Last name"
              />
            </label>
          </div>
          <button className="primary-button submit-button" type="submit" disabled={isSaving}>
            {isSaving ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />}
            {isSaving ? "Saving..." : "Save name"}
          </button>
        </form>
      </section>
    </div>
  );
}

function TrackDialog({
  track,
  isSaving,
  onClose,
  onSave,
}: {
  track: Track | null;
  isSaving: boolean;
  onClose: () => void;
  onSave: (draft: TrackDraft) => Promise<void>;
}) {
  const [title, setTitle] = useState(track?.title ?? "");
  const [artist, setArtist] = useState(track?.artist ?? "");
  const [album, setAlbum] = useState(track?.album ?? "");
  const [lyrics, setLyrics] = useState(track?.lyrics ?? "");
  const [kinescopeId, setKinescopeId] = useState(track?.kinescope_id ?? "");
  const [sunoUrl, setSunoUrl] = useState(track?.suno_url ?? "");
  const [spotifyUrl, setSpotifyUrl] = useState(track?.spotify_url ?? "");
  const [audienceRoles, setAudienceRoles] = useState<TrackAudienceRole[]>(
    track?.audience_roles ?? ["Family"],
  );
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [mediaType, setMediaType] = useState<Track["media_type"]>(
    track?.media_type ?? (track?.kinescope_id ? "video" : "audio"),
  );
  const [validationError, setValidationError] = useState("");

  const handleAudio = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (file && file.type !== "audio/mpeg" && !file.name.toLowerCase().endsWith(".mp3")) {
      setValidationError("Please choose an MP3 file.");
      event.target.value = "";
      return;
    }
    setValidationError("");
    if (file) {
      setSunoUrl("");
      setSpotifyUrl("");
    }
    setAudioFile(file);
  };

  const handleCover = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (file && !file.type.startsWith("image/")) {
      setValidationError("Please choose an image file for the artwork.");
      event.target.value = "";
      return;
    }
    setValidationError("");
    setCoverFile(file);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (audienceRoles.length === 0) {
      setValidationError("Choose at least one audience role for this song.");
      return;
    }
    if (!title.trim()) {
      setValidationError("Add a title so your family can find this item.");
      return;
    }
    const normalizedSunoUrl = sunoUrl.trim()
      ? normalizeSunoSongUrl(sunoUrl)
      : null;
    if (sunoUrl.trim() && !normalizedSunoUrl) {
      setValidationError("Paste a public Suno song link, such as https://suno.com/song/...");
      return;
    }
    const normalizedSpotifyUrl = spotifyUrl.trim()
      ? normalizeSpotifyTrackUrl(spotifyUrl)
      : null;
    if (spotifyUrl.trim() && !normalizedSpotifyUrl) {
      setValidationError("Paste a Spotify track link, such as https://open.spotify.com/track/...");
      return;
    }
    if (normalizedSunoUrl && normalizedSpotifyUrl) {
      setValidationError("Use one streaming link per song.");
      return;
    }
    if (
      mediaType !== "video" &&
      !audioFile &&
      !normalizedSunoUrl &&
      !normalizedSpotifyUrl &&
      !(track?.audio_path && !track.suno_url && !track.spotify_url)
    ) {
      setValidationError("Choose an MP3 file or add a public Suno or Spotify song link.");
      return;
    }
    if (mediaType !== "audio" && !kinescopeId.trim()) {
      setValidationError("Add the Kinescope video ID for this video.");
      return;
    }
    setValidationError("");
    await onSave({
      id: track?.id,
      title,
      artist,
      album,
      media_type: mediaType,
      audio_path: track?.audio_path ?? null,
      suno_url: normalizedSunoUrl,
      spotify_url: normalizedSpotifyUrl,
      kinescope_id: kinescopeId,
      audience_roles: audienceRoles,
      lyrics,
      cover_path: track?.cover_path ?? null,
      audioFile,
      coverFile,
    });
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !isSaving) onClose();
    }}>
      <section className="dialog-card track-dialog" role="dialog" aria-modal="true" aria-labelledby="track-dialog-title">
        <div className="track-dialog-head">
          <div>
            <span className="dialog-kicker">{track ? "MAKE IT JUST RIGHT" : "GROW YOUR COLLECTION"}</span>
            <h2 id="track-dialog-title">{track ? "Edit this favorite" : "Add to the family library"}</h2>
            <p className="dialog-subtitle">A few details make everything easier to find.</p>
          </div>
          <button className="icon-button" aria-label="Close" onClick={onClose} disabled={isSaving}>
            <X size={19} />
          </button>
        </div>
        <form onSubmit={(event) => void submit(event)} className="dialog-form track-form">
          {validationError && <div className="form-error" role="alert">{validationError}</div>}
          <div className="form-row">
            <label>
              <span className="field-label">Title <span className="required">*</span></span>
              <input value={title} onChange={(event) => setTitle(event.target.value)} required placeholder="Song or video title" />
            </label>
            <label>
              Artist
              <input value={artist} onChange={(event) => setArtist(event.target.value)} placeholder="Who made it?" />
            </label>
          </div>
          <div className="form-row">
            <label>
              Album or collection
              <input value={album} onChange={(event) => setAlbum(event.target.value)} placeholder="Optional" />
            </label>
            <label>
              This item is
              <select value={mediaType} onChange={(event) => setMediaType(event.target.value as Track["media_type"])}>
                <option value="audio">An MP3, Suno, or Spotify song</option>
                <option value="video">A Kinescope video</option>
                <option value="both">A song and a video</option>
              </select>
            </label>
          </div>
          <fieldset className="role-picker">
            <legend>Visible to</legend>
            <div className="role-options">
              {TRACK_AUDIENCE_ROLES.map((role) => (
                <label className="role-option" key={role}>
                  <input
                    type="checkbox"
                    checked={audienceRoles.includes(role)}
                    onChange={(event) => {
                      setAudienceRoles((roles) =>
                        event.target.checked
                          ? [...roles, role]
                          : roles.filter((existing) => existing !== role),
                      );
                      setValidationError("");
                    }}
                  />
                  <span>{role}</span>
                </label>
              ))}
            </div>
            <small className="field-hint">Admins can see every song. Select the account roles allowed to see this one.</small>
          </fieldset>
          {mediaType !== "video" && (
            <>
              <label>
                Suno published song link
                <input
                  type="url"
                  value={sunoUrl}
                  onChange={(event) => {
                    setSunoUrl(event.target.value);
                    if (event.target.value.trim()) {
                      setSpotifyUrl("");
                      setAudioFile(null);
                    }
                    setValidationError("");
                  }}
                  placeholder="https://suno.com/song/..."
                />
                <small className="field-hint">Paste the public link to your published Suno song.</small>
              </label>
              <label>
                Spotify track link
                <input
                  type="url"
                  value={spotifyUrl}
                  onChange={(event) => {
                    setSpotifyUrl(event.target.value);
                    if (event.target.value.trim()) {
                      setSunoUrl("");
                      setAudioFile(null);
                    }
                    setValidationError("");
                  }}
                  placeholder="https://open.spotify.com/track/..."
                />
                <small className="field-hint">Paste the public Spotify link to a track.</small>
              </label>
              <label className="upload-field">
                <span className="upload-copy">
                  <ArrowDownToLine size={17} />
                  <span><strong>{audioFile?.name ?? (track?.audio_path ? "Replace the MP3 (optional)" : "Choose an MP3 file (optional)")}</strong><small>Use an MP3 file instead of a Suno or Spotify link, up to 100 MB</small></span>
                </span>
                <input type="file" accept=".mp3,audio/mpeg" onChange={handleAudio} />
                <span className="upload-browse">Browse</span>
              </label>
            </>
          )}
          {mediaType !== "audio" && (
            <label>
              <span className="field-label">Kinescope video ID <span className="required">*</span></span>
              <input value={kinescopeId} onChange={(event) => setKinescopeId(event.target.value)} placeholder="The ID from your Kinescope video link" />
              <small className="field-hint">Paste just the ID, not the full embed URL.</small>
            </label>
          )}
          <label className="upload-field">
            <span className="upload-copy">
              <Disc3 size={17} />
              <span><strong>{coverFile?.name ?? (track?.cover_path ? "Replace artwork (optional)" : "Add cover artwork (optional)")}</strong><small>JPG, PNG, or WebP image</small></span>
            </span>
            <input type="file" accept="image/*" onChange={handleCover} />
            <span className="upload-browse">Browse</span>
          </label>
          <label>
            Lyrics
            <textarea
              value={lyrics}
              onChange={(event) => setLyrics(event.target.value)}
              rows={5}
              placeholder={"Add lyrics here, with a blank line between verses.\n\nYour family can open them while listening."}
            />
          </label>
          <div className="dialog-form-actions">
            <button className="secondary-button" type="button" onClick={onClose} disabled={isSaving}>Cancel</button>
            <button className="primary-button" type="submit" disabled={isSaving}>
              {isSaving ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />}
              {isSaving ? "Saving..." : track ? "Save changes" : "Add to library"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds)) return "0:00";
  const minutes = Math.floor(seconds / 60);
  const remaining = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remaining}`;
}

export default App;
