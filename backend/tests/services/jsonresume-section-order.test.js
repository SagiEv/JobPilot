'use strict';

const { reorderSections } = require('../../services/cv/jsonresumeSectionOrder');

describe('jsonresume-section-order', () => {
    describe('reorderSections', () => {
        it('should return HTML unchanged for stackoverflow theme', () => {
            // Arrange
            const html = '<html><body><header></header><section>Work</section></body></html>';

            // Act
            const result = reorderSections(html, 'stackoverflow');

            // Assert
            expect(result).toBe(html);
        });

        it('should return HTML unchanged for unknown theme', () => {
            // Arrange
            const html = '<html><body><header></header><section>A</section></body></html>';

            // Act
            const result = reorderSections(html, 'unknown-theme');

            // Assert
            expect(result).toBe(html);
        });

        it('should return HTML unchanged when no </header> found', () => {
            // Arrange
            const html = '<html><body><div>No header</div></body></html>';

            // Act
            const result = reorderSections(html, 'claude');

            // Assert
            expect(result).toBe(html);
        });

        it('should return HTML unchanged when less than 2 sections', () => {
            // Arrange
            const html = '<html><body><header></header><section class="section"><h2>Skills</h2></section></body></html>';

            // Act
            const result = reorderSections(html, 'architects-portfolio');

            // Assert
            expect(result).toBe(html);
        });

        it('should reorder architects-portfolio sections into canonical order', () => {
            // Arrange — put Work before Skills (wrong order)
            const html = [
                '<html><body><header></header>',
                '<section class="resume-section"><h2>Work</h2><p>content</p></section>',
                '<section class="resume-section"><h2>Skills</h2><p>content</p></section>',
                '</body></html>',
            ].join('');

            // Act
            const result = reorderSections(html, 'architects-portfolio');

            // Assert — Skills should come before Work
            const skillsIdx = result.indexOf('Skills');
            const workIdx = result.indexOf('Work');
            expect(skillsIdx).toBeLessThan(workIdx);
        });

        it('should reorder claude theme sections while keeping all sections inside .container', () => {
            // Arrange — Education is originally last before closing </div> of .container
            const html = [
                '<html><body><div class="container"><header></header>',
                '<div class="summary"><p>My summary</p></div>',
                '<section class="section"><div class="section-title">Experience</div><p>exp</p></section>',
                '<section class="section"><div class="section-title">Skills</div><p>sk</p></section>',
                '<section class="section"><div class="section-title">Projects</div><p>proj</p></section>',
                '<section class="section"><div class="section-title">Education</div><p>edu</p></section>',
                '</div></body></html>',
            ].join('');

            // Act
            const result = reorderSections(html, 'claude');

            // Assert — canonical order AND closing </div> of .container stays at the very end before </body>
            const summaryIdx = result.indexOf('My summary');
            const skillsIdx = result.indexOf('Skills');
            const eduIdx = result.indexOf('Education');
            const projIdx = result.indexOf('Projects');
            const expIdx = result.indexOf('Experience');
            const containerCloseIdx = result.lastIndexOf('</div></body>');

            expect(summaryIdx).toBeLessThan(skillsIdx);
            expect(skillsIdx).toBeLessThan(eduIdx);
            expect(eduIdx).toBeLessThan(projIdx);
            expect(projIdx).toBeLessThan(expIdx);
            expect(expIdx).toBeLessThan(containerCloseIdx);
            expect(result.slice(eduIdx, projIdx)).not.toContain('</div><section');
        });

        it('should reorder data-driven sections without ejecting Professional Experience outside wrapper div', () => {
            const html = [
                '<html><body><div class="sc-flkahu jHZfpz"><header></header>',
                '<section class="sc-cxBFFk hSrAzT"><h2>Professional Experience</h2><p>exp</p></section>',
                '<section class="sc-cxBFFk hSrAzT"><h2>Education</h2><p>edu</p></section>',
                '<section class="sc-cxBFFk hSrAzT"><h2>Technical Skills</h2><p>sk</p></section>',
                '<section class="sc-cxBFFk hSrAzT"><h2>Key Projects</h2><p>proj</p></section>',
                '</div></body></html>',
            ].join('');

            const result = reorderSections(html, 'data-driven');

            const skillsIdx = result.indexOf('Technical Skills');
            const eduIdx = result.indexOf('Education');
            const projIdx = result.indexOf('Key Projects');
            const expIdx = result.indexOf('Professional Experience');
            expect(skillsIdx).toBeLessThan(eduIdx);
            expect(eduIdx).toBeLessThan(projIdx);
            expect(projIdx).toBeLessThan(expIdx);
            // Wrapper </div> must remain AFTER Professional Experience
            expect(result).toMatch(/Professional Experience[\s\S]*<\/section><\/div><\/body>/);
        });

        it('should honor custom middle sectionOrder while keeping Summary first and Additional Information last', () => {
            const html = [
                '<html><body><div class="container"><header></header>',
                '<section class="section"><div class="section-title">Additional Information</div><p>extra</p></section>',
                '<section class="section"><div class="section-title">Skills</div><p>sk</p></section>',
                '<section class="section"><div class="section-title">Education</div><p>edu</p></section>',
                '<section class="section"><div class="section-title">Projects</div><p>proj</p></section>',
                '<section class="section"><div class="section-title">Experience</div><p>exp</p></section>',
                '<div class="summary"><p>My summary</p></div>',
                '</div></body></html>',
            ].join('');

            const result = reorderSections(html, 'claude', ['experience', 'projects', 'technicalSkills', 'education']);

            const summaryIdx = result.indexOf('My summary');
            const expIdx = result.indexOf('Experience');
            const projIdx = result.indexOf('Projects');
            const skillsIdx = result.indexOf('Skills');
            const eduIdx = result.indexOf('Education');
            const addIdx = result.indexOf('Additional Information');

            expect(summaryIdx).toBeLessThan(expIdx);
            expect(expIdx).toBeLessThan(projIdx);
            expect(projIdx).toBeLessThan(skillsIdx);
            expect(skillsIdx).toBeLessThan(eduIdx);
            expect(eduIdx).toBeLessThan(addIdx);
        });
    });
});
