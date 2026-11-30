import { auth } from "@/auth";
import { authorizeBookingChat } from "@/lib/chat";
import { v2 as cloudinary } from "cloudinary";
import { NextRequest, NextResponse } from "next/server";

cloudinary.config({
  cloud_name:
    process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,

  api_key:
    process.env.NEXT_PUBLIC_CLOUDINARY_API_KEY,

  api_secret:
    process.env.CLOUDINARY_API_SECRET,
});

export async function POST(
  request: NextRequest
) {
  try {
    const session = await auth();

    if (!session?.user) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    let body: {
      type?: string;
      bookingId?: string;
    } = {};

    try {
      const bodyText = await request.text();

      if (bodyText) {
        body = JSON.parse(bodyText);
      }
    } catch {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    const uploadType = body.type ?? "property";

    let folder = "nsuk-nest/properties";

    if (uploadType === "profile") {
      if (
        session.user.role !== "student" &&
        session.user.role !== "agent"
      ) {
        return NextResponse.json(
          {
            error:
              "Only students and agents can upload profile photos.",
          },
          { status: 403 }
        );
      }

      folder = "nsuk-nest/profiles";
    } else if (uploadType === "chat") {
      if (!body.bookingId) {
        return NextResponse.json(
          { error: "Booking ID is required." },
          { status: 400 }
        );
      }

      try {
        await authorizeBookingChat(body.bookingId);
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "";

        if (message === "UNAUTHORIZED") {
          return NextResponse.json(
            { error: "Unauthorized" },
            { status: 401 }
          );
        }

        if (message === "BOOKING_NOT_FOUND") {
          return NextResponse.json(
            { error: "Booking not found." },
            { status: 404 }
          );
        }

        if (
          message === "FORBIDDEN" ||
          message === "INVALID_BOOKING_ID" ||
          message === "CHAT_PAYMENT_NOT_VERIFIED"
        ) {
          return NextResponse.json(
            {
              error:
                "You are not authorized to upload images to this conversation.",
            },
            { status: 403 }
          );
        }

        throw error;
      }

      folder =
        `nsuk-nest/chat/${body.bookingId}`;
    } else if (uploadType === "property") {
      if (session.user.role !== "agent") {
        return NextResponse.json(
          {
            error:
              "Only agents can upload property media.",
          },
          { status: 403 }
        );
      }
    } else {
      return NextResponse.json(
        { error: "Invalid upload type." },
        { status: 400 }
      );
    }

    const cloudName =
      process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;

    const apiKey =
      process.env.NEXT_PUBLIC_CLOUDINARY_API_KEY;

    const apiSecret =
      process.env.CLOUDINARY_API_SECRET;

    if (!cloudName || !apiKey || !apiSecret) {
      console.error(
        "Cloudinary environment variables are missing."
      );

      return NextResponse.json(
        {
          error:
            "Image uploads are temporarily unavailable.",
        },
        { status: 500 }
      );
    }

    const timestamp = Math.round(
      Date.now() / 1000
    );

    const signature =
      cloudinary.utils.api_sign_request(
        {
          timestamp,
          folder,
        },
        apiSecret
      );

    return NextResponse.json({
      timestamp,
      signature,
      folder,
      cloudName,
      apiKey,
    });
  } catch (error) {
    console.error(
      "Cloudinary signing error:",
      error
    );

    return NextResponse.json(
      {
        error:
          "Unable to generate upload signature.",
      },
      { status: 500 }
    );
  }
}