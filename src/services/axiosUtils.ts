import { baseCanvasUrl } from "@/features/canvas/services/canvasServiceUtils";
import { isServer } from "@tanstack/react-query";
import axios, { AxiosInstance, AxiosError } from "axios";
import { showErrorToast } from "@/app/MyToaster";
import { createCanvasRequestQueue } from "./canvasRequestQueue";
import { towardFakeCanvas } from "./fakeCanvas";

const canvasBaseUrl = "https://snow.instructure.com/api/v1/";
// New Quizzes has its own API beside v1, with its own proxy route
const canvasNewQuizBaseUrl = "https://snow.instructure.com/api/quiz/v1/";
const isCanvasUrl = (url: string | undefined) =>
  !!url && (url.startsWith(canvasBaseUrl) || url.startsWith(canvasNewQuizBaseUrl));

export const axiosClient: AxiosInstance = axios.create();

if (!isServer) {
  axiosClient.interceptors.request.use((config) => {
    if (config.url && config.url.startsWith(canvasBaseUrl)) {
      const newUrl = config.url.replace(canvasBaseUrl, "/api/canvas/");
      config.url = newUrl;
    } else if (config.url && config.url.startsWith(canvasNewQuizBaseUrl)) {
      config.url = config.url.replace(canvasNewQuizBaseUrl, "/api/canvas-new-quiz/");
    }
    return config;
  });
  // the browser's Canvas calls, a few at a time as the server sends them on
  // (see below): the browser opens only six connections to the app, and
  // Canvas calls holding them all made the course's own files wait. No
  // retries here: the server already retries.
  const canvasQueue = createCanvasRequestQueue({ maxConcurrent: 3, maxRetries: 0 });
  const send = axios.getAdapter(axios.defaults.adapter);
  axiosClient.defaults.adapter = (config) => (config.url?.startsWith("/api/canvas") ? canvasQueue.run(config, send) : send(config));
} else {
  // The browser's Canvas calls come through the /api/canvas proxy, so queueing
  // here covers every Canvas request the app makes.
  const canvasQueue = createCanvasRequestQueue();
  const send = axios.getAdapter(axios.defaults.adapter);
  // the walkthrough's fake Canvas, when set (see towardFakeCanvas)
  const fake = process.env.CANVAS_FAKE_URL;
  axiosClient.defaults.adapter = (config) =>
    isCanvasUrl(config.url)
      ? canvasQueue.run({ ...config, url: towardFakeCanvas(config.url!, fake) }, send)
      : send(config);

  const token = process.env.CANVAS_TOKEN;
  if (!token) {
    console.error("CANVAS_TOKEN not in environment");
  } else {
    axiosClient.interceptors.request.use((config) => {
      if (isCanvasUrl(config.url)) {
        config.headers.set("Authorization", `Bearer ${token}`);
      }
      return config;
    });
  }
}

axiosClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    const errorMessage = getAxiosErrorMessage(error);
    if (errorMessage) showErrorToast(errorMessage);
    return Promise.reject(error);
  }
);

// One-line summary; logging the AxiosError itself dumps the whole socket
export function describeAxiosError(error: AxiosError) {
  const method = error.config?.method?.toUpperCase() ?? "";
  const url = decodeURI(error.config?.url ?? "");
  const status = error.response
    ? `${error.response.status} ${error.response.statusText}`
    : (error.code ?? "no response");
  const data = error.response?.data;
  const body =
    data === undefined
      ? ""
      : ` ${typeof data === "string" ? data : JSON.stringify(data)}`.slice(0, 500);
  return `${method} ${url} -> ${status}: ${error.message}${body}`;
}

export function getAxiosErrorMessage(error: AxiosError) {
  if (error.response) {
    console.log("response error", describeAxiosError(error));
    const responseErrorText =
      typeof error.response.data === "object"
        ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (error.response.data as any).error
        : error.response.data;

    if (
      !isServer &&
      error.config?.method?.toUpperCase() !== "GET" &&
      error.response.status !== 403 &&
      !error.config?.url?.includes(baseCanvasUrl)
    ) {
      return `Error: ${
        error.response.status
      } - ${responseErrorText}, ${decodeURI(error.response.config.url ?? "")}`;
    }
  } else if (error.request) {
    if (!isServer) {
      return "Error: No response from server";
    }
  } else {
    if (!isServer) {
      return `Error: ${error.message}`;
    }
  }
  return "";
}
