import { LogOut } from "lucide-react";
import { useState } from "react";
import { usedCharacters } from "../../shared/rules.ts";
import type { AppState, Scene } from "../../shared/types.ts";
import { call } from "./api.ts";
import { signOut } from "./auth.ts";
import { Board } from "./components/Board.tsx";
import { BreakdownFailed, BreakdownRunning } from "./components/BreakdownStatus.tsx";
import { readResetToken, ResetPassword } from "./components/ResetPassword.tsx";
import { Notifications } from "./components/Notifications.tsx";
import { SceneUnavailable } from "./components/SceneUnavailable.tsx";
import { ShareDialog } from "./components/ShareDialog.tsx";
import { readVerifyToken, VerifyEmail } from "./components/VerifyEmail.tsx";
import { SceneForm } from "./components/SceneForm.tsx";
import { SignIn } from "./components/SignIn.tsx";
import { ThemeButton } from "./components/ThemeButton.tsx";
import { Combobox } from "./ui/Combobox.tsx";
import { useAct, useAppState, useHash } from "./hooks.ts";
import { Button } from "./ui/shadcn/button.tsx";

const NEW = "new";

export function App() {
  const { state, online, signedOut, onSignIn, onSignOut } = useAppState();
  const [hash] = useHash();
  const resetToken = readResetToken(hash);
  const verifyToken = readVerifyToken(hash);
  if (verifyToken) return <VerifyEmail key={verifyToken} token={verifyToken} />;
  if (resetToken) return <ResetPassword key={resetToken} token={resetToken} />;
  if (signedOut) return <SignIn onSignIn={onSignIn} />;
  if (!state) {
    return (
      <p className="px-6 py-20 text-center" role="status">
        {online ? "Завантажуємо…" : "Чекаємо на сервер. Перевірте, чи запущено npm run dev."}
      </p>
    );
  }
  return <Workspace state={state} online={online} onSignOut={onSignOut} />;
}

interface WorkspaceProps {
  state: AppState;
  online: boolean;
  onSignOut: () => void;
}

function Workspace({ state, online, onSignOut }: WorkspaceProps) {
  const [hash, setHash] = useHash();
  const { act, error, clearError } = useAct();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [sharingId, setSharingId] = useState<string | null>(null);

  const { user, scenes, characters, llm, people, shared, notifications, mailReady } = state;
  const guest = shared.find((s) => s.scene.id === hash);
  const own = scenes.find((s) => s.id === hash);
  const unavailable = hash !== "" && hash !== NEW && !guest && !own;
  const scene = hash === "" ? scenes.at(-1) : own;

  const openScene = guest?.scene ?? scene;
  const used = usedCharacters(scenes);

  const leave = () => {
    // The next person must not land on the address of this one's scene.
    setHash("");
    onSignOut();
  };
  const create = (text: string) =>
    act(async () => setHash((await call("createScene", {}, { text })).id));
  const retry = (target: Scene, text?: string) =>
    act(() => call("retryBreakdown", { sceneId: target.id }, { text }));

  return (
    <>
      <header className="flex bg-background min-h-14 flex-wrap items-center justify-between gap-x-2 gap-y-2 px-4 py-2 md:px-7">
        <span className="font-semibold">Mini Storyboard Studio</span>
        <div className="flex min-w-0 items-center gap-2 md:order-last">
          <span className="hidden max-w-48 truncate text-muted-foreground lg:inline">
            {user.email}
          </span>
          <Notifications
            notifications={notifications}
            openSceneId={openScene?.id}
            onOpen={setHash}
            act={act}
          />
          <ThemeButton />
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={`Вийти з акаунта ${user.email}`}
            title={`Вийти (${user.email})`}
            onClick={() => act(() => signOut().then(leave))}
          >
            <LogOut />
          </Button>
        </div>
        {scenes.length + shared.length > 0 && (
          <nav className="flex min-w-0 gap-2 md:ml-auto" aria-label="Сцени">
            <Combobox
              className="w-[55vw] md:w-80"
              label="Сцена"
              placeholder="Нова сцена"
              canSearch
              options={[
                ...scenes.map((s, i) => ({ value: s.id, label: `${i + 1}. ${s.title}` })).reverse(),
                ...shared.map(({ scene: s, owner }) => ({
                  value: s.id,
                  label: `${s.title} (${owner})`,
                })),
              ]}
              value={openScene?.id ?? null}
              onChange={setHash}
            />
            {(scene || guest || unavailable) && (
              <Button type="button" variant="outline" onClick={() => setHash(NEW)}>
                Нова сцена
              </Button>
            )}
          </nav>
        )}
      </header>

      {(!online || error) && (
        <div
          role="alert"
          className="fixed bottom-5 left-1/2 z-60 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-4 rounded-md bg-red-700 px-4 py-2.5 text-white"
        >
          <span>
            {online ? error : "Зв'язок із сервером втрачено, відновлюємо. Дані збережено."}
          </span>
          {online && (
            <Button type="button" variant="outline" className="bg-transparent" onClick={clearError}>
              Закрити
            </Button>
          )}
        </div>
      )}

      {unavailable && <SceneUnavailable user={user} onLeave={() => setHash("")} />}

      {guest && (
        <Board
          key={guest.scene.id}
          scene={guest.scene}
          scenes={[guest.scene]}
          characters={guest.characters}
          warnings={[]}
          owner={guest.owner}
          act={act}
        />
      )}

      {!scene && !guest && !unavailable && (
        <SceneForm
          key="new"
          llm={llm}
          characters={characters}
          used={used}
          scenes={scenes}
          shared={shared}
          onOpen={setHash}
          onSubmit={create}
          act={act}
        />
      )}

      {scene?.breakdown.status === "running" && (
        <BreakdownRunning breakdown={scene.breakdown} text={scene.text} />
      )}

      {scene?.breakdown.status === "failed" &&
        (editingId === scene.id ? (
          <SceneForm
            key={scene.id}
            llm={llm}
            characters={characters}
            used={used}
            initialText={scene.text}
            act={act}
            onSubmit={async (text) => {
              const ok = await retry(scene, text);
              if (ok) setEditingId(null);
              return ok;
            }}
          />
        ) : (
          <BreakdownFailed
            breakdown={scene.breakdown}
            onRetry={() => retry(scene)}
            onEdit={() => setEditingId(scene.id)}
          />
        ))}

      {scene?.breakdown.status === "done" && (
        <Board
          key={scene.id}
          scene={scene}
          scenes={scenes}
          characters={characters}
          warnings={scene.breakdown.warnings}
          onShare={() => setSharingId(scene.id)}
          act={act}
        />
      )}
      {sharingId && (
        <ShareDialog
          sceneId={sharingId}
          user={user}
          mailReady={mailReady}
          people={people[sharingId] ?? []}
          onClose={() => setSharingId(null)}
        />
      )}
    </>
  );
}
