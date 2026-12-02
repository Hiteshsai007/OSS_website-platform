export type CoreTeamRole =
  | "President"
  | "Vice President"
  | "Secretary"
  | "Joint Secretary"
  | "Tech Lead"
  | "Faculty Coordinator";

export interface CoreTeamEntry {
  id: string;
  role: CoreTeamRole;
  name: string | null;
  initials: string;
  avatarUrl: string | null;
  description: string;
  linkedinUrl: string | null;
  githubUrl: string | null;
}

export const CORE_TEAM_ROSTER: readonly CoreTeamEntry[] = [
  {
    id: "president-hitesh",
    role: "President",
    name: "B V HITESH SAI",
    initials: "HS",
    avatarUrl: "https://avatars.githubusercontent.com/u/172893304?v=4",
    description: "Provides overall club leadership and platform governance.",
    linkedinUrl:
      "https://www.linkedin.com/in/b-v-hitesh-sai-419413314?utm_source=share_via&utm_content=profile&utm_medium=member_android",
    githubUrl: "https://github.com/Hiteshsai007",
  },
  {
    id: "vp-tarun",
    role: "Vice President",
    name: "TARUN N",
    initials: "TN",
    avatarUrl: "https://avatars.githubusercontent.com/u/182778025?v=4",
    description: "Supports club operations and delegated coordination.",
    linkedinUrl:
      "https://www.linkedin.com/in/tarun-n-in?utm_source=share_via&utm_content=profile&utm_medium=member_android",
    githubUrl: "https://github.com/Tarun4201",
  },
  {
    id: "vp-harsha",
    role: "Vice President",
    name: "HARSHA B",
    initials: "HB",
    avatarUrl: "https://avatars.githubusercontent.com/u/254725029?v=4",
    description: "Supports club operations and delegated coordination.",
    linkedinUrl:
      "https://www.linkedin.com/in/harsha-b-603570340?utm_source=share_via&utm_content=profile&utm_medium=member_android",
    githubUrl: "https://github.com/harshab054",
  },
  {
    id: "secretary-rakshitha",
    role: "Secretary",
    name: "RAKSHITHA J K",
    initials: "RJ",
    avatarUrl: "https://avatars.githubusercontent.com/u/219715763?v=4",
    description: "Maintains club records, documentation and communications.",
    linkedinUrl:
      "https://www.linkedin.com/in/rakshitha-j-k-6ba573301?utm_source=share_via&utm_content=profile&utm_medium=member_android",
    githubUrl: "https://github.com/Rakshitha-JK7",
  },
  {
    id: "joint-secretary-shreekar",
    role: "Joint Secretary",
    name: "SHREEKAR BHAT A P",
    initials: "SB",
    avatarUrl: "https://avatars.githubusercontent.com/u/273062099?v=4",
    description: "Supports administrative records and event coordination.",
    linkedinUrl:
      "https://www.linkedin.com/in/shreekara-bhat-a-p-05b2b2397?utm_source=share_via&utm_content=profile&utm_medium=member_android",
    githubUrl: "https://github.com/Shreekar-cloud",
  },
  {
    id: "tech-lead-yashwanth",
    role: "Tech Lead",
    name: "YASHWANTH GOWDA H",
    initials: "YG",
    avatarUrl: "https://avatars.githubusercontent.com/u/205219189?v=4",
    description: "Coordinates technical projects, contributors and reviews.",
    linkedinUrl:
      "https://www.linkedin.com/in/yashwanth-gowda-h-007278336?utm_source=share_via&utm_content=profile&utm_medium=member_android",
    githubUrl: "https://github.com/Yashwanth-202011",
  },
  {
    id: "tech-lead-siddharth",
    role: "Tech Lead",
    name: "SIDDHARTH C",
    initials: "SC",
    avatarUrl: "https://avatars.githubusercontent.com/u/185116051?v=4",
    description: "Coordinates technical projects, contributors and reviews.",
    linkedinUrl:
      "https://www.linkedin.com/in/siddharth-c-665585336?utm_source=share_via&utm_content=profile&utm_medium=member_android",
    githubUrl: "https://github.com/NizzyStark",
  },
  {
    id: "faculty-coordinator",
    role: "Faculty Coordinator",
    name: null,
    initials: "FC",
    avatarUrl: null,
    description: "Faculty advisor slot left open for upcoming appointment.",
    linkedinUrl: null,
    githubUrl: null,
  },
] as const;
