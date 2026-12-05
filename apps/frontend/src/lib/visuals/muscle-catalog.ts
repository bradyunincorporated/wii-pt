import type { ExerciseId } from "./preferences";

export type MuscleGroupId =
  | "quadriceps"
  | "glutes"
  | "hamstrings"
  | "calves"
  | "deltoid_middle"
  | "supraspinatus"
  | "deltoid_stabilizers"
  | "mid_lower_trapezius"
  | "upper_trapezius";

export type MuscleRole = "primary" | "stabilizer" | "caution";
export type CameraPreset = "front" | "three-quarter" | "back";

export interface MuscleInfo {
  id: MuscleGroupId;
  name: string;
  role: MuscleRole;
  viewHint: CameraPreset;
  summary: string;
}

export const EXERCISE_MUSCLES: Record<ExerciseId, MuscleInfo[]> = {
  "mini-squat": [
    {
      id: "quadriceps",
      name: "Quadriceps femoris",
      role: "primary",
      viewHint: "front",
      summary: "Paces your 3-second knee bend on the way down and extends the knees to stand tall.",
    },
    {
      id: "glutes",
      name: "Gluteus maximus & medius",
      role: "primary",
      viewHint: "back",
      summary: "Supports hip hinge control and helps keep hips centered over your stance.",
    },
    {
      id: "hamstrings",
      name: "Hamstrings",
      role: "stabilizer",
      viewHint: "back",
      summary: "Co-contracts along the back of the thigh to steady the knee joint.",
    },
    {
      id: "calves",
      name: "Gastrocnemius & soleus",
      role: "stabilizer",
      viewHint: "back",
      summary: "Controls forward shin glide and ankle balance over your feet.",
    },
  ],
  "side-arm-raise": [
    {
      id: "deltoid_middle",
      name: "Middle deltoid",
      role: "primary",
      viewHint: "front",
      summary: "Raises the arm outward toward comfortable shoulder height.",
    },
    {
      id: "supraspinatus",
      name: "Supraspinatus",
      role: "primary",
      viewHint: "back",
      summary: "Deep rotator-cuff muscle that initiates smooth arm elevation.",
    },
    {
      id: "mid_lower_trapezius",
      name: "Middle & lower trapezius",
      role: "stabilizer",
      viewHint: "back",
      summary: "Anchors and guides the shoulder blade smoothly along the ribcage.",
    },
    {
      id: "upper_trapezius",
      name: "Upper trapezius (shrug watch)",
      role: "caution",
      viewHint: "front",
      summary: "Highlights in amber if shoulders hike toward your ears; aim to keep it relaxed.",
    },
  ],
};
