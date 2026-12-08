import { NetworkErrorKindSchema, type AppError } from "@/lib/ipc/errors";

/** The label of a shortcut to Settings → General offered with the error. */
export type ErrorAction = "Change timeout" | "Open settings" | null;

export type RequestErrorText = { title: string; hint: string; action: ErrorAction };

/**
 * Title, hint, and settings shortcut for a request that got no response
 * (`http_execute` failure). The Rust message is shown as well.
 */
export function describeRequestError(error: AppError): RequestErrorText {
  if (error.code === "network") {
    const kind = NetworkErrorKindSchema.safeParse(error.details?.["kind"]);
    switch (kind.success ? kind.data : "other") {
      case "dns":
        return {
          title: "Couldn't find the server",
          hint: "Check the host name in the address. If it comes from a variable, check that variable's value.",
          action: null,
        };
      case "connect":
        return {
          title: "Couldn't connect to the server",
          hint: "The server may be down, or the port may be wrong.",
          action: null,
        };
      case "timeout":
        return {
          title: "The request timed out",
          hint: "The server did not answer in time. Try again, or allow more time in Settings.",
          action: "Change timeout",
        };
      case "tls":
        return {
          title: "The server's certificate isn't trusted",
          hint: "The connection was stopped to keep it safe. For a local or test server you can turn off certificate verification in Settings.",
          action: "Open settings",
        };
      case "tooManyRedirects":
        return {
          title: "Too many redirects",
          hint: "The server kept redirecting. Check the address, or turn off Follow redirects in Settings to see the first answer.",
          action: "Open settings",
        };
      case "bodyTooLarge":
        return {
          title: "The response is too large",
          hint: "Banqeer stopped reading it to protect your memory.",
          action: null,
        };
      case "other":
        break;
    }
  }
  if (error.code === "validation") {
    return {
      title: "The request couldn't be sent",
      hint: "Something in the request is not valid. Check the address, headers, and body.",
      action: null,
    };
  }
  if (error.code === "io") {
    return {
      title: "The request couldn't be sent",
      hint: "A file used by the request could not be read, or the connection broke while reading the answer.",
      action: null,
    };
  }
  return {
    title: "The request failed",
    hint: "Try again. If it keeps failing, check the address and your network.",
    action: null,
  };
}
