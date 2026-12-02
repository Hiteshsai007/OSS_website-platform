import { NextResponse } from "next/server";

export interface ApiErrorDetail {
  code: string;
  message: string;
}

export function apiSuccess<T>(data: T, status = 200) {
  return NextResponse.json(
    {
      success: true as const,
      data,
      error: null,
    },
    { status },
  );
}

export function apiError(
  code: string,
  message: string,
  status = 400,
  headers?: HeadersInit,
) {
  return NextResponse.json(
    {
      success: false as const,
      data: null,
      error: {
        code,
        message,
      },
    },
    { status, headers },
  );
}
