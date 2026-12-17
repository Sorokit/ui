import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { Input } from "./Input";

export type FormValues = Record<string, string>;

export interface FormContextValue {
  values: FormValues;
  setValue: (name: string, value: string) => void;
  /** Returns true when the form state has an entry for `name`. */
  hasValue: (name: string) => boolean;
}

const FormContext = createContext<FormContextValue | null>(null);

/** Read the surrounding form state, or `null` outside a `<Form>`. */
export function useFormContext(): FormContextValue | null {
  return useContext(FormContext);
}

export interface FormProps
  extends Omit<React.FormHTMLAttributes<HTMLFormElement>, "onSubmit"> {
  /** Initial form state. Fields with a matching name read their value from here. */
  initialValues?: FormValues;
  /** Called with the current form state on submit. */
  onSubmit?: (values: FormValues) => void;
  children?: React.ReactNode;
}

/**
 * Minimal form-state container. `<FormField>` children register their value
 * here, and `onSubmit` receives exactly what the fields display.
 */
export function Form({ initialValues, onSubmit, children, ...props }: FormProps) {
  const [values, setValues] = useState<FormValues>(() => ({ ...initialValues }));
  // Mirror of `values` (written alongside every state update) so submit and
  // `hasValue` always read the latest state, even before a re-render.
  const valuesRef = useRef(values);

  const setValue = useCallback((name: string, value: string) => {
    setValues((prev) => {
      if (prev[name] === value) return prev;
      const next = { ...prev, [name]: value };
      valuesRef.current = next;
      return next;
    });
  }, []);

  const hasValue = useCallback(
    (name: string) => Object.prototype.hasOwnProperty.call(valuesRef.current, name),
    [],
  );

  const ctx = useMemo<FormContextValue>(
    () => ({ values, setValue, hasValue }),
    [values, setValue, hasValue],
  );

  return (
    <FormContext.Provider value={ctx}>
      <form
        noValidate
        {...props}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit?.(valuesRef.current);
        }}
      >
        {children}
      </form>
    </FormContext.Provider>
  );
}

export interface FormFieldProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "value" | "defaultValue" | "onChange" | "name" | "prefix"
  > {
  name: string;
  label?: string;
  hint?: string;
  error?: string;
  /** Used only when the form state has no value for `name`. */
  defaultValue?: string;
  onChange?: (value: string) => void;
}

/**
 * Text field bound to the surrounding `<Form>` state (#1286).
 *
 * The form state is the source of truth: the input always renders
 * `values[name]`, so what the user sees and what submit sends can never
 * diverge. On mount the field compares its own `defaultValue` with the form
 * state and resolves a mismatch — the form value wins when present, otherwise
 * the default seeds the form. Outside a `<Form>` it behaves as a plain
 * controlled-by-itself input.
 */
export function FormField({
  name,
  defaultValue = "",
  onChange,
  ...props
}: FormFieldProps) {
  const form = useFormContext();
  const [localValue, setLocalValue] = useState(defaultValue);

  // Mount sync: if the form has no entry for this field, seed it with the
  // field's default so submit sends what the input shows. If the form already
  // holds a value, nothing is written — the field renders the form value.
  useEffect(() => {
    if (!form) return;
    if (!form.hasValue(name)) {
      form.setValue(name, defaultValue);
    }
    // Only on mount / when the field is re-bound to another name.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);

  // Render the form value when present; until the mount sync commits, fall
  // back to the default, which is exactly what the sync will write. This keeps
  // the server-rendered and first client render identical (no hydration
  // mismatch) and avoids a controlled/uncontrolled switch.
  const value = form
    ? (form.values[name] ?? defaultValue)
    : localValue;

  return (
    <Input
      {...props}
      name={name}
      value={value}
      onChange={(e) => {
        const next = e.target.value;
        if (form) form.setValue(name, next);
        else setLocalValue(next);
        onChange?.(next);
      }}
    />
  );
}
