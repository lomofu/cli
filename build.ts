import { $ } from "bun";
import { version } from "./package.json";

const build = await Bun.build({
  entrypoints: ["src/main.tsx"],
  outdir: "dist",
  target: "bun",
  minify: true,
  define: {
    "process.env.NODE_ENV": '"production"',
    "process.env.DEV": '"false"',
  },
  plugins: [
    {
      name: "omit-ink-devtools",
      setup(builder) {
        builder.onLoad({ filter: /ink\/build\/devtools\.js$/ }, () => ({
          contents: "export {}",
          loader: "js",
        }));
      },
    },
  ],
});
if (!build.success) throw new AggregateError(build.logs, "Bundle failed");
const targets = process.argv.includes("--all")
  ? ["arm64", "x64"]
  : [process.arch];
for (const arch of targets) {
  const target = "bun-" + process.platform + "-" + arch;
  const dir = arch === process.arch ? "dist" : "dist/" + arch;
  const outfile = dir + "/lomo";
  await $`bun build dist/main.js --compile --target=${target} --minify --no-compile-autoload-dotenv --no-compile-autoload-bunfig --outfile ${outfile}`;
  if (process.platform === "darwin") {
    await $`codesign -fs - ${outfile}`;
    await $`codesign --verify ${outfile}`;
  }
  const archive = `lomo-${version}-${process.platform}-${arch}.tar.gz`;
  await $`tar -czf ${"dist/" + archive} -C ${dir} lomo`.env({
    ...process.env,
    COPYFILE_DISABLE: "1",
  });
  await $`shasum -a 256 ${archive} > ${archive + ".sha256"}`.cwd("dist");
}
