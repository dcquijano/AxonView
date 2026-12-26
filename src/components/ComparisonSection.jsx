import React from 'react';
import { SPEC_ROWS } from '../data/useCases';

export default function ComparisonSection() {
  return (
    <section id="comparison" className="py-16 sm:py-24 bg-[#fafbff]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6">
        <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-12">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Built for Speed, Security &amp; Every Workflow
          </h2>
          <p className="mt-3 text-sm sm:text-base text-slate-600">
            Everything you need for fast, encrypted remote access across desktop and mobile platforms.
          </p>
        </div>

        {/* Clean 2-column specification table matching screenshot 4 */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <table className="w-full border-collapse text-left">
            <tbody>
              {SPEC_ROWS.map((row, index) => (
                <tr
                  key={row.label}
                  className={index !== SPEC_ROWS.length - 1 ? 'border-b border-slate-200' : ''}
                >
                  <th
                    scope="row"
                    className="w-[34%] sm:w-[32%] bg-white px-5 sm:px-7 py-4 sm:py-5 text-sm sm:text-base font-medium text-slate-800 border-r border-slate-200 align-middle"
                  >
                    {row.label}
                  </th>
                  <td className="bg-[#eff3ff] px-5 sm:px-7 py-4 sm:py-5 text-sm sm:text-base text-slate-700 align-middle">
                    {row.value}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
