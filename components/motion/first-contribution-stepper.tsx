'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, RotateCcw } from 'lucide-react';
import Stepper, { Step } from '@/components/motion/Stepper';
import { buttonClasses } from '@/components/ui/button';

export function FirstContributionStepper() {
  const [step, setStep] = useState(1);

  return (
    <div className="mt-3.5">
      <Stepper
        accentColor="#2da44e"
        backButtonText="Back"
        completeButtonText="Done"
        completedContent={
          <div className="space-y-3 py-1">
            <h2 className="text-sm font-semibold text-foreground">Ready to make your first PR</h2>
            <p className="text-xs leading-5 text-muted">
              Browse open issues synced from club repositories and request one to get started.
            </p>
            <button
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-fg hover:underline"
              onClick={() => setStep(1)}
              type="button"
            >
              <RotateCcw aria-hidden="true" className="size-3.5" />
              Review steps again
            </button>
          </div>
        }
        frame={false}
        indicator="numbers"
        nextButtonText="Next"
        onFinalStepCompleted={() => setStep(4)}
        onStepChange={setStep}
        radius={12}
        step={step}
        width="100%"
      >
        <Step title="Explore">
          <div className="space-y-1.5">
            <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-accent-fg">Step 01</p>
            <h2 className="text-sm font-semibold text-foreground">Find something interesting</h2>
            <p className="text-xs leading-5 text-muted">
              Browse club projects and choose a problem you want to understand.
            </p>
          </div>
        </Step>
        <Step title="Issue">
          <div className="space-y-1.5">
            <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-accent-fg">Step 02</p>
            <h2 className="text-sm font-semibold text-foreground">Start with an issue</h2>
            <p className="text-xs leading-5 text-muted">
              Read the project guidance and ask questions before you begin.
            </p>
          </div>
        </Step>
        <Step title="Build">
          <div className="space-y-1.5">
            <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-accent-fg">Step 03</p>
            <h2 className="text-sm font-semibold text-foreground">Build, share and learn</h2>
            <p className="text-xs leading-5 text-muted">
              Work in the open, get feedback and make the project better.
            </p>
          </div>
        </Step>
      </Stepper>

      <div className="mt-4 border-t border-border pt-4">
        <Link
          className={buttonClasses({
            variant: 'outline',
            size: 'sm',
            className: 'w-full justify-between'
          })}
          href="/contribute"
        >
          <span>See the contribution guide</span>
          <ArrowUpRight aria-hidden="true" className="size-4 text-accent-fg" />
        </Link>
      </div>
    </div>
  );
}
