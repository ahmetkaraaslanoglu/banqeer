import { Eye, EyeOff } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { VariableInput } from "@/components/editor/variable-input";
import type { Auth } from "@/lib/ipc/schemas/request";

import { AUTH_TYPES, emptyAuth } from "./body-types";
import { OptionMenu } from "./option-menu";

const API_KEY_PLACES = [
  { value: "header", label: "Header" },
  { value: "query", label: "Query params" },
] as const;

type AuthSectionProps = {
  auth: Auth;
  onChange: (auth: Auth) => void;
};

/** Request auth: type menu and the fields of that type. */
export function AuthSection({ auth, onChange }: AuthSectionProps) {
  return (
    <div className="flex flex-col gap-3 text-xs">
      <OptionMenu
        label="Auth type"
        value={auth.type}
        options={AUTH_TYPES}
        className="self-start"
        onChange={(type) => {
          if (type !== auth.type) onChange(emptyAuth(type));
        }}
      />
      <AuthFields auth={auth} onChange={onChange} />
    </div>
  );
}

function AuthFields({ auth, onChange }: AuthSectionProps) {
  switch (auth.type) {
    case "none":
      return <p className="text-muted-foreground">This request does not use authorization.</p>;
    case "basic":
      return (
        <Fields note="Sent as the Authorization header.">
          <Field
            label="Username"
            value={auth.username}
            onChange={(username) => {
              onChange({ ...auth, username });
            }}
          />
          <Field
            label="Password"
            secret
            value={auth.password}
            onChange={(password) => {
              onChange({ ...auth, password });
            }}
          />
        </Fields>
      );
    case "bearer":
      return (
        <Fields note="Sent as the Authorization header.">
          <Field
            label="Token"
            secret
            value={auth.token}
            onChange={(token) => {
              onChange({ ...auth, token });
            }}
          />
        </Fields>
      );
    case "apiKey":
      return (
        <Fields
          note={
            auth.in === "header"
              ? `Sent as the ${auth.key || "<key>"} header.`
              : "Added as the last query parameter."
          }
        >
          <Field
            label="Key"
            value={auth.key}
            onChange={(key) => {
              onChange({ ...auth, key });
            }}
          />
          <Field
            label="Value"
            secret
            value={auth.value}
            onChange={(value) => {
              onChange({ ...auth, value });
            }}
          />
          <div className="flex items-center gap-3">
            <span className="w-20 shrink-0 text-muted-foreground">Add to</span>
            <OptionMenu
              label="Add to"
              value={auth.in}
              options={API_KEY_PLACES}
              onChange={(place) => {
                onChange({ ...auth, in: place });
              }}
            />
          </div>
        </Fields>
      );
  }
}

function Fields({ note, children }: { note: string; children: ReactNode }) {
  return (
    <div className="flex max-w-xl flex-col gap-2">
      {children}
      <p className="pl-[5.75rem] text-[11px] text-muted-foreground">{note}</p>
    </div>
  );
}

type FieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  secret?: boolean;
};

function Field({ label, value, onChange, secret = false }: FieldProps) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <div className="flex items-center gap-3">
      <label htmlFor={id} className="w-20 shrink-0 text-muted-foreground">
        {label}
      </label>
      <div className="flex h-7 min-w-0 flex-1 items-stretch rounded-md border bg-muted/40 focus-within:border-ring focus-within:bg-background">
        <VariableInput
          containerClassName="flex-1"
          id={id}
          type={secret && !shown ? "password" : "text"}
          value={value}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          onChange={(event) => {
            onChange(event.target.value);
          }}
          className="min-w-0 flex-1 bg-transparent px-2 font-mono text-xs outline-none"
        />
        {secret && (
          <button
            type="button"
            aria-label={shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
            onClick={() => {
              setShown(!shown);
            }}
            className="flex w-7 items-center justify-center text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            {shown ? (
              <EyeOff aria-hidden className="size-3.5" />
            ) : (
              <Eye aria-hidden className="size-3.5" />
            )}
          </button>
        )}
      </div>
    </div>
  );
}
